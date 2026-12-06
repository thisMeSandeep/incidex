// Embeddings (step 5.3): what a job embeds and stores, how edits and races are handled, and
// the BullMQ worker on real Redis: a save is embedded within seconds, a failed job is retried,
// a permanent failure is not, and the sweep finds rows no job was queued for. The model is a
// fake that runs here: tests never call OpenRouter (packages/ai tests its client).
import { type Embedder, EmbeddingFailed } from "@incidex/ai";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../src/db";
import {
  type EmbeddingWorker,
  embedRow,
  emptyEmbeddingQueue,
  startEmbeddingWorker,
} from "../src/embeddings/service";
import { createIncident, updateIncident } from "../src/incidents/service";
import {
  deleteSolution,
  recordSolution,
  updateSolution,
} from "../src/solutions/service";
import { makeUser, makeWorkspace } from "./helpers";

type FakeEmbedder = Embedder & { texts: string[] };

/** A model that answers at once with a vector made from the text; fails as told first. */
function fakeEmbedder(
  options: {
    model?: string;
    size?: number;
    failures?: Error[];
    during?: (text: string) => Promise<void>;
  } = {},
): FakeEmbedder {
  const failures = [...(options.failures ?? [])];
  const texts: string[] = [];
  return {
    model: options.model ?? "test/fake",
    texts,
    async embed(text) {
      texts.push(text);
      await options.during?.(text);
      const failure = failures.shift();
      if (failure) throw failure;
      return Array.from(
        { length: options.size ?? 1024 },
        (_, i) => ((text.length + i) % 10) / 10,
      );
    },
  };
}

async function setup() {
  const { actor: admin, workspace } = await makeWorkspace(
    await makeUser("Admin"),
  );
  const solution = (fields: Record<string, unknown> = {}) =>
    recordSolution(admin, {
      title: "Checkout pool exhausted",
      symptoms: "remaining connection slots are reserved",
      rootCause: "v2.14 halved the pool",
      fix: "DB_POOL_SIZE=50",
      tags: ["postgres"],
      ...fields,
    });
  return { admin, workspace, solution };
}

/** What the row holds now. */
async function stored(table: "solutions" | "incidents", id: string) {
  const { rows } = await getDb().execute<{
    model: string | null;
    size: number | null;
  }>(
    sql`SELECT embedding_model AS model, vector_dims(embedding) AS size FROM ${sql.identifier(table)} WHERE id = ${id}`,
  );
  return rows[0];
}

async function waitFor(check: () => Promise<boolean>, ms = 5_000) {
  const until = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > until) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe("embedRow", () => {
  it("stores an embedding of the whole text, with secrets masked, and its model", async () => {
    const { workspace, solution } = await setup();
    const saved = await solution({
      symptoms:
        "connect to postgres://app:hunter2@db:5432 failed for ana@acme.test",
    });
    const model = fakeEmbedder();
    const target = {
      kind: "solution",
      workspaceId: workspace.id,
      id: saved.id,
    } as const;

    expect(await embedRow(target, model)).toBe("stored");
    expect(await stored("solutions", saved.id)).toEqual({
      model: "test/fake",
      size: 1024,
    });
    expect(model.texts[0]).toBe(
      [
        "Checkout pool exhausted",
        "Tags: postgres",
        "Symptoms: connect to postgres://[credentials]@db:5432 failed for [email]",
        "Root cause: v2.14 halved the pool",
        "Fix: DB_POOL_SIZE=50",
      ].join("\n\n"),
    );

    // Already done: no second call.
    expect(await embedRow(target, model)).toBe("current");
    expect(model.texts).toHaveLength(1);
  });

  it("incidents: the title and the description", async () => {
    const { admin, workspace } = await setup();
    const incident = await createIncident(admin, {
      title: "Checkout 500s",
      description: "Since the v2.14 deploy",
      severity: "SEV2",
    });
    const model = fakeEmbedder();
    expect(
      await embedRow(
        { kind: "incident", workspaceId: workspace.id, id: incident.id },
        model,
      ),
    ).toBe("stored");
    expect(model.texts).toEqual(["Checkout 500s\n\nSince the v2.14 deploy"]);
    expect((await stored("incidents", incident.id))?.size).toBe(1024);
  });

  it("an edit of the text clears it; other edits and the same text keep it", async () => {
    const { admin, workspace, solution } = await setup();
    const saved = await solution();
    const target = {
      kind: "solution",
      workspaceId: workspace.id,
      id: saved.id,
    } as const;
    const embed = () => embedRow(target, fakeEmbedder());
    const model = async () => (await stored("solutions", saved.id))?.model;

    await embed();
    await updateSolution(admin, {
      solutionId: saved.id,
      link: "https://example.com/pr/1",
    });
    await updateSolution(admin, {
      solutionId: saved.id,
      fix: "DB_POOL_SIZE=50",
    });
    expect(await model()).toBe("test/fake");

    for (const change of [
      { title: "Pool exhausted" },
      { symptoms: "timeouts" },
      { rootCause: "unknown" },
      { fix: "restart" },
      { tags: "postgres,pool" },
    ]) {
      await embed();
      await updateSolution(admin, { solutionId: saved.id, ...change });
      expect(await model(), JSON.stringify(change)).toBeNull();
    }

    const incident = await createIncident(admin, {
      title: "Checkout 500s",
      severity: "SEV2",
    });
    const incidentTarget = {
      kind: "incident",
      workspaceId: workspace.id,
      id: incident.id,
    } as const;
    await embedRow(incidentTarget, fakeEmbedder());
    await updateIncident(admin, {
      incidentId: incident.id,
      severity: "SEV1",
      status: "identified",
    });
    expect((await stored("incidents", incident.id))?.model).toBe("test/fake");
    await updateIncident(admin, {
      incidentId: incident.id,
      description: "Pool exhausted",
    });
    expect((await stored("incidents", incident.id))?.model).toBeNull();
  });

  it("text edited while the model answers: the old meaning is not stored", async () => {
    const { admin, workspace, solution } = await setup();
    const saved = await solution();
    const model = fakeEmbedder({
      during: async () => {
        await updateSolution(admin, {
          solutionId: saved.id,
          fix: "Rolled back",
        });
      },
    });
    expect(
      await embedRow(
        { kind: "solution", workspaceId: workspace.id, id: saved.id },
        model,
      ),
    ).toBe("changed");
    expect((await stored("solutions", saved.id))?.model).toBeNull();
  });

  it("another model's embedding is replaced", async () => {
    const { workspace, solution } = await setup();
    const saved = await solution();
    const target = {
      kind: "solution",
      workspaceId: workspace.id,
      id: saved.id,
    } as const;
    await embedRow(target, fakeEmbedder({ model: "old/model" }));
    expect(await embedRow(target, fakeEmbedder({ model: "new/model" }))).toBe(
      "stored",
    );
    expect((await stored("solutions", saved.id))?.model).toBe("new/model");
  });

  it("a deleted row, or one in another workspace, is gone", async () => {
    const { admin, workspace, solution } = await setup();
    const saved = await solution();
    const other = await makeWorkspace(await makeUser("Other"));
    expect(
      await embedRow(
        { kind: "solution", workspaceId: other.workspace.id, id: saved.id },
        fakeEmbedder(),
      ),
    ).toBe("gone");
    await deleteSolution(admin, { solutionId: saved.id });
    expect(
      await embedRow(
        { kind: "solution", workspaceId: workspace.id, id: saved.id },
        fakeEmbedder(),
      ),
    ).toBe("gone");
  });

  it("a vector of the wrong size is refused for good, and nothing is stored", async () => {
    const { workspace, solution } = await setup();
    const saved = await solution();
    const error = await embedRow(
      { kind: "solution", workspaceId: workspace.id, id: saved.id },
      fakeEmbedder({ size: 1536 }),
    ).catch((e) => e);
    expect(error).toBeInstanceOf(EmbeddingFailed);
    expect(error.retryable).toBe(false);
    expect(error.message).toMatch(/returned 1536 numbers.*needs a migration/);
    expect((await stored("solutions", saved.id))?.model).toBeNull();
  });

  it("long text is cut to what the model reads", async () => {
    const { workspace, solution } = await setup();
    const saved = await solution({
      symptoms: "x".repeat(10_000),
      rootCause: "y".repeat(10_000),
      fix: "z".repeat(10_000),
    });
    const model = fakeEmbedder();
    await embedRow(
      { kind: "solution", workspaceId: workspace.id, id: saved.id },
      model,
    );
    expect(model.texts[0]).toHaveLength(16_000);
    expect(model.texts[0]).toMatch(/^Checkout pool exhausted/);
  });
});

describe("the worker (BullMQ, real Redis)", () => {
  let worker: EmbeddingWorker | undefined;
  afterEach(async () => {
    await worker?.close();
    worker = undefined;
  });

  /** A worker on an empty queue, so it runs only this test's jobs. */
  async function start(embedder: Embedder) {
    await emptyEmbeddingQueue();
    worker = startEmbeddingWorker({ embedder });
    return worker;
  }

  const filled = (id: string) => async () =>
    (await stored("solutions", id))?.model != null;

  it("a saved solution gets its embedding within a few seconds", async () => {
    const { solution } = await setup();
    await start(fakeEmbedder());
    const started = Date.now();
    const saved = await solution();
    // 1.5 s of debounce (step 5.5), then the call.
    await waitFor(filled(saved.id), 4_000);
    expect(Date.now() - started).toBeLessThan(4_000);
  });

  it("a failed job is retried, and then stored", async () => {
    const { solution } = await setup();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const model = fakeEmbedder({
      failures: [new EmbeddingFailed("OpenRouter answered 503", true)],
    });
    await start(model);
    const saved = await solution();
    // The first retry is 2 s later.
    await waitFor(filled(saved.id), 6_000);
    expect(model.texts).toHaveLength(2);
    expect(String(errors.mock.calls.at(-1)?.[0])).toMatch(
      /attempt 1 of 5, will retry\): OpenRouter answered 503/,
    );
    errors.mockRestore();
  });

  it("a failure no retry can fix is not retried", async () => {
    const { solution } = await setup();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const model = fakeEmbedder({
      failures: [
        new EmbeddingFailed(
          "OpenRouter refused OPENROUTER_API_KEY (401)",
          false,
        ),
      ],
    });
    await start(model);
    const saved = await solution();
    await waitFor(async () => errors.mock.calls.length > 0);
    // Longer than the first retry's delay.
    await new Promise((r) => setTimeout(r, 3_000));
    expect(model.texts).toHaveLength(1);
    expect((await stored("solutions", saved.id))?.model).toBeNull();
    expect(String(errors.mock.calls[0]?.[0])).toMatch(
      /giving up until the next sweep\): OpenRouter refused/,
    );
    errors.mockRestore();
  });

  it("the sweep embeds rows that no job was queued for, once they are quiet", async () => {
    const { workspace, solution } = await setup();
    const old = await solution({ title: "Saved before step 5.3" });
    const recent = await solution({ title: "Saved a moment ago" });
    const otherModel = await solution({ title: "Embedded by an older model" });
    await embedRow(
      { kind: "solution", workspaceId: workspace.id, id: otherModel.id },
      fakeEmbedder({ model: "old/model" }),
    );
    await getDb().execute(
      sql`UPDATE solutions SET updated_at = now() - interval '2 minutes' WHERE id IN (${old.id}, ${otherModel.id})`,
    );
    // No jobs: start() empties the queue the saves wrote to.
    const model = fakeEmbedder();
    await start(model);

    await waitFor(filled(old.id));
    await waitFor(
      async () =>
        (await stored("solutions", otherModel.id))?.model === "test/fake",
    );
    // Changed less than a minute ago: its own job would be on the way.
    expect((await stored("solutions", recent.id))?.model).toBeNull();
  });
});

describe("when Redis is down", () => {
  it("saves still succeed at once; the sweep embeds them later", async () => {
    const { admin } = await setup();
    vi.stubEnv("REDIS_URL", "redis://127.0.0.1:1");
    vi.resetModules();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const solutions = await import("../src/solutions/service");
    const redis = await import("../src/redis");
    try {
      const started = Date.now();
      const saved = await solutions.recordSolution(admin, {
        title: "Saved without Redis",
        symptoms: "x",
        fix: "y",
      });
      expect(Date.now() - started).toBeLessThan(1_500);
      expect((await stored("solutions", saved.id))?.model).toBeNull();
    } finally {
      await redis.closeRedis();
      vi.unstubAllEnvs();
      errors.mockRestore();
    }
  });
});
