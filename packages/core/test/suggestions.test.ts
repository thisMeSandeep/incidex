// Similar incidents on the incident page and "Used this fix" (step 5.5). The model is
// conceptEmbedder: words in one group share a meaning (pool, database, connections, postgres...).
import { randomUUIDv7 } from "node:crypto";
import type { SuggestionsChanged } from "@incidex/shared";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  authenticateAgentToken,
  createAgentToken,
} from "../src/agents/service";
import { setQueryEmbedderForTests } from "../src/embeddings/query";
import {
  type EmbeddingWorker,
  embedRow,
  emptyEmbeddingQueue,
  startEmbeddingWorker,
} from "../src/embeddings/service";
import { Forbidden, NotFound } from "../src/errors";
import {
  type IncidentSubscription,
  subscribeIncidentEvents,
} from "../src/events/service";
import { createIncident, updateIncident } from "../src/incidents/service";
import { closeRedis } from "../src/redis";
import {
  deleteSolution,
  getSolution,
  markSolutionUsed,
  recordSolution,
  unmarkSolutionUsed,
} from "../src/solutions/service";
import { incidentSuggestions } from "../src/suggestions/service";
import { conceptEmbedder } from "./concept-embedder";
import { addMember, makeAgent, makeUser, makeWorkspace } from "./helpers";

let subscription: IncidentSubscription;
const hints: SuggestionsChanged[] = [];

beforeAll(async () => {
  subscription = await subscribeIncidentEvents({
    onRow: () => {},
    onAgents: () => {},
    onSuggestions: (hint) => hints.push(hint),
    onResync: () => {},
  });
});

afterAll(async () => {
  await subscription.stop();
  await closeRedis();
});

afterEach(() => {
  setQueryEmbedderForTests(null);
  vi.restoreAllMocks();
});

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function waitFor(check: () => Promise<boolean> | boolean, ms = 5_000) {
  const until = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > until) throw new Error("timed out");
    await sleep(50);
  }
}

const hintsFor = (incidentId: string) =>
  hints.filter((hint) => hint.incidentId === incidentId);

async function setup() {
  const { actor: admin, workspace } = await makeWorkspace(
    await makeUser("Admin"),
  );
  const { actor: responder } = await addMember(workspace, "Bo", "responder");
  const { actor: viewer } = await addMember(workspace, "Cy", "viewer");
  const model = conceptEmbedder();
  setQueryEmbedderForTests(model);
  /** An incident, embedded as the worker would (unless told not to). */
  const incident = async (title: string, embed = true) => {
    const saved = await createIncident(admin, { title, severity: "SEV2" });
    if (embed) {
      await embedRow(
        { kind: "incident", workspaceId: workspace.id, id: saved.id },
        model,
      );
    }
    return saved;
  };
  const solution = async (title: string, incidentId?: string, embed = true) => {
    const saved = await recordSolution(admin, {
      incidentId,
      title,
      symptoms: title,
      rootCause: "the cause",
      fix: "the fix",
    });
    if (embed) {
      await embedRow(
        { kind: "solution", workspaceId: workspace.id, id: saved.id },
        model,
      );
    }
    return saved;
  };
  return {
    admin,
    responder,
    viewer,
    workspace,
    model,
    incident,
    solution,
  };
}

describe("incidentSuggestions", () => {
  it("an old incident like this one, and the fix recorded on it, with similarity, root cause and fix", async () => {
    const { incident, solution, viewer } = await setup();
    const old = await incident("Database pool saturated");
    // Not close in its own words: found through the old incident it was recorded on.
    const fix = await solution("Raised the limit", old.id, false);
    await incident("Disk full on replica");
    const current = await incident("Postgres connections exhausted");
    // This incident's own solution is not suggested to it.
    await solution("Postgres pool exhausted again", current.id);

    const result = await incidentSuggestions(viewer, {
      incidentId: current.id,
    });
    expect(result.status).toBe("ready");
    expect(result.incidents).toEqual([
      expect.objectContaining({
        id: old.id,
        title: "Database pool saturated",
        solutionCount: 1,
        similarity: expect.any(Number),
      }),
    ]);
    expect(result.fixes).toEqual([
      expect.objectContaining({
        id: fix.id,
        title: "Raised the limit",
        rootCause: "the cause",
        fix: "the fix",
        usageCount: 0,
        incidentTitle: "Database pool saturated",
        via: "incident",
        similarity: result.incidents[0]?.similarity,
      }),
    ]);
  });

  it("a fix close in its own words is suggested too; nothing related, nothing", async () => {
    const { incident, solution, viewer } = await setup();
    const fix = await solution("Postgres pool exhausted");
    await solution("Disk full on replica");
    const current = await incident("Database connections refused");
    const result = await incidentSuggestions(viewer, {
      incidentId: current.id,
    });
    expect(result.fixes.map((f) => [f.id, f.via])).toEqual([
      [fix.id, "solution"],
    ]);
    expect(result.fixes[0]?.similarity).toBeGreaterThan(0.45);

    const unrelated = await incident("Kubernetes ingress annotations");
    expect(
      await incidentSuggestions(viewer, { incidentId: unrelated.id }),
    ).toMatchObject({ status: "ready", fixes: [], incidents: [] });
  });

  it("not embedded yet: pending; without a model: off", async () => {
    const { incident, viewer } = await setup();
    await incident("Database pool saturated");
    const current = await incident("Postgres connections exhausted", false);
    expect(
      await incidentSuggestions(viewer, { incidentId: current.id }),
    ).toEqual({ status: "pending", used: [], fixes: [], incidents: [] });

    // Embedded by another model (EMBEDDING_MODEL changed): not comparable, pending until the
    // sweep embeds it again.
    await embedRow(
      { kind: "incident", workspaceId: viewer.workspaceId, id: current.id },
      conceptEmbedder("old/model"),
    );
    expect(
      (await incidentSuggestions(viewer, { incidentId: current.id })).status,
    ).toBe("pending");

    setQueryEmbedderForTests(null);
    expect(
      await incidentSuggestions(viewer, { incidentId: current.id }),
    ).toEqual({ status: "off", used: [], fixes: [], incidents: [] });
  });

  it("another workspace's incident, or a malformed id, is NotFound; its incidents never match", async () => {
    const { incident, viewer } = await setup();
    const other = await makeWorkspace(await makeUser("Other"));
    const theirs = await createIncident(other.actor, {
      title: "Database pool saturated",
      severity: "SEV2",
    });
    for (const incidentId of [theirs.id, "not-a-uuid"]) {
      await expect(
        incidentSuggestions(viewer, { incidentId }),
      ).rejects.toBeInstanceOf(NotFound);
    }
    const current = await incident("Postgres connections exhausted");
    const model = conceptEmbedder();
    await embedRow(
      { kind: "incident", workspaceId: other.workspace.id, id: theirs.id },
      model,
    );
    expect(
      (await incidentSuggestions(viewer, { incidentId: current.id })).incidents,
    ).toEqual([]);
  });
});

describe("markSolutionUsed and unmarkSolutionUsed", () => {
  it("counts once per incident, lists it as used here, and leaves the suggestions", async () => {
    const { incident, solution, responder, admin, viewer } = await setup();
    const old = await incident("Database pool saturated");
    const fix = await solution("Postgres pool exhausted", old.id);
    const current = await incident("Postgres connections exhausted");
    const input = { solutionId: fix.id, incidentId: current.id };

    expect(await markSolutionUsed(responder, input)).toEqual({
      ...input,
      usageCount: 1,
      alreadyMarked: false,
    });
    // A second click, or someone else: no second count.
    expect(await markSolutionUsed(admin, input)).toMatchObject({
      usageCount: 1,
      alreadyMarked: true,
    });

    const result = await incidentSuggestions(viewer, {
      incidentId: current.id,
    });
    expect(result.used).toEqual([
      expect.objectContaining({
        id: fix.id,
        usedByName: "Bo",
        usedByType: "human",
        usageCount: 1,
      }),
    ]);
    expect(result.fixes.map((f) => f.id)).not.toContain(fix.id);

    // Used on another incident: counted again.
    const later = await incident("Database connections refused");
    expect(
      await markSolutionUsed(responder, { ...input, incidentId: later.id }),
    ).toMatchObject({ usageCount: 2 });
  });

  it("two at once count once (the unique key, not a check in code)", async () => {
    const { incident, solution, responder, admin } = await setup();
    const fix = await solution("Postgres pool exhausted");
    const current = await incident("Postgres connections exhausted");
    const input = { solutionId: fix.id, incidentId: current.id };
    const results = await Promise.all([
      markSolutionUsed(responder, input),
      markSolutionUsed(admin, input),
      markSolutionUsed(responder, input),
    ]);
    expect(results.filter((r) => !r.alreadyMarked)).toHaveLength(1);
    expect((await getSolution(admin, { solutionId: fix.id })).usageCount).toBe(
      1,
    );
  });

  it("undo takes the count back; undoing again changes nothing", async () => {
    const { incident, solution, responder, admin } = await setup();
    const fix = await solution("Postgres pool exhausted");
    const current = await incident("Postgres connections exhausted");
    const input = { solutionId: fix.id, incidentId: current.id };
    await markSolutionUsed(responder, input);
    expect(await unmarkSolutionUsed(admin, input)).toEqual({
      ...input,
      usageCount: 0,
      removed: true,
    });
    expect(await unmarkSolutionUsed(admin, input)).toMatchObject({
      usageCount: 0,
      removed: false,
    });
    // Marked again after an undo: counted again.
    expect(await markSolutionUsed(responder, input)).toMatchObject({
      usageCount: 1,
    });
  });

  it("a viewer may not; another workspace's ids and a deleted solution are NotFound", async () => {
    const { incident, solution, viewer, responder, admin } = await setup();
    const fix = await solution("Postgres pool exhausted");
    const current = await incident("Postgres connections exhausted");
    await expect(
      markSolutionUsed(viewer, { solutionId: fix.id, incidentId: current.id }),
    ).rejects.toBeInstanceOf(Forbidden);

    const other = await makeWorkspace(await makeUser("Other"));
    const theirIncident = await createIncident(other.actor, {
      title: "Theirs",
      severity: "SEV2",
    });
    const theirFix = await recordSolution(other.actor, {
      title: "Theirs",
      symptoms: "x",
      fix: "y",
    });
    for (const input of [
      { solutionId: theirFix.id, incidentId: current.id },
      { solutionId: fix.id, incidentId: theirIncident.id },
    ]) {
      await expect(markSolutionUsed(responder, input)).rejects.toBeInstanceOf(
        NotFound,
      );
      await expect(unmarkSolutionUsed(responder, input)).rejects.toBeInstanceOf(
        NotFound,
      );
    }
    expect(
      (await getSolution(other.actor, { solutionId: theirFix.id })).usageCount,
    ).toBe(0);

    // Suggested, then deleted before the click.
    await deleteSolution(admin, { solutionId: fix.id });
    await expect(
      markSolutionUsed(responder, {
        solutionId: fix.id,
        incidentId: current.id,
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  it("an agent's retry with the same idempotency key marks once", async () => {
    const { incident, solution, admin, workspace } = await setup();
    const fix = await solution("Postgres pool exhausted");
    const current = await incident("Postgres connections exhausted");
    const { agent } = await makeAgent(workspace, admin.id, "Claude Code");
    const { token } = await createAgentToken(admin, {
      agentId: agent.id,
      scope: "read_write",
    });
    const { actor, tokenId } = await authenticateAgentToken(token);
    const key = `test-key-${randomUUIDv7()}`;
    const input = { solutionId: fix.id, incidentId: current.id };
    const first = await markSolutionUsed(actor, input, { tokenId, key });
    const onReplay = vi.fn();
    const again = await markSolutionUsed(actor, input, {
      tokenId,
      key,
      onReplay,
    });
    expect(again).toEqual(first);
    expect(onReplay).toHaveBeenCalledOnce();
    expect(first).toMatchObject({ usageCount: 1, alreadyMarked: false });
    const result = await incidentSuggestions(admin, {
      incidentId: current.id,
    });
    expect(result.used[0]).toMatchObject({
      usedByName: "Claude Code",
      usedByType: "agent",
    });
  });
});

describe("live: the page is told to fetch the suggestions again", () => {
  it("when the incident's embedding is stored, and when a fix is marked or unmarked", async () => {
    const { incident, solution, responder } = await setup();
    const current = await incident("Postgres connections exhausted");
    await waitFor(() => hintsFor(current.id).length === 1);

    const fix = await solution("Postgres pool exhausted");
    const input = { solutionId: fix.id, incidentId: current.id };
    await markSolutionUsed(responder, input);
    await waitFor(() => hintsFor(current.id).length === 2);
    // Already marked: nothing changed, nobody is told.
    await markSolutionUsed(responder, input);
    await unmarkSolutionUsed(responder, input);
    await waitFor(() => hintsFor(current.id).length === 3);
    await sleep(100);
    expect(hintsFor(current.id)).toHaveLength(3);
    expect(hintsFor(current.id)[0]).toEqual({
      type: "suggestions",
      workspaceId: responder.workspaceId,
      incidentId: current.id,
    });
  });

  describe("through the worker (BullMQ, real Redis)", () => {
    let worker: EmbeddingWorker | undefined;
    afterEach(async () => {
      await worker?.close();
      worker = undefined;
    });

    it("a new incident like an old one shows the old fix within a few seconds; quick edits embed once", async () => {
      const { incident, solution, admin, viewer } = await setup();
      const old = await incident("Database pool saturated");
      const fix = await solution("Raised the limit", old.id, false);
      const model = conceptEmbedder();
      await emptyEmbeddingQueue();
      worker = startEmbeddingWorker({ embedder: model });

      const started = Date.now();
      const current = await createIncident(admin, {
        title: "Checkout failing",
        severity: "SEV1",
      });
      // An agent fills the description in soon after. Without the debounce, the first job
      // would have embedded "Checkout failing" by now; with it, one embedding of the last text.
      await sleep(500);
      await updateIncident(admin, {
        incidentId: current.id,
        description: "Postgres connections exhausted",
      });
      await waitFor(() => hintsFor(current.id).length > 0);
      const result = await incidentSuggestions(viewer, {
        incidentId: current.id,
      });
      expect(Date.now() - started).toBeLessThan(4_000);
      expect(result.fixes.map((f) => f.id)).toEqual([fix.id]);
      expect(model.texts).toEqual([
        "Checkout failing\n\nPostgres connections exhausted",
      ]);
    });
  });
});
