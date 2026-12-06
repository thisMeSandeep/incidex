// Hybrid search (step 5.4): keywords and meaning in one query, merged by reciprocal rank
// fusion; similar incidents. The model is conceptEmbedder (test/concept-embedder.ts): words
// in one group share a meaning, so a query can match by meaning without sharing a word.
import { solutions } from "@incidex/db";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "../src/actor";
import { getDb } from "../src/db";
import {
  allowFilteredVectorSearch,
  fusedSearch,
  fusedSearchQuery,
} from "../src/embeddings/data";
import { setQueryEmbedderForTests } from "../src/embeddings/query";
import { embedRow } from "../src/embeddings/service";
import { NotFound, ValidationFailed } from "../src/errors";
import {
  createIncident,
  searchSimilarIncidents,
} from "../src/incidents/service";
import { recordSolution, searchSolutions } from "../src/solutions/service";
import { conceptEmbedder } from "./concept-embedder";
import { addMember, makeUser, makeWorkspace } from "./helpers";

afterEach(() => {
  setQueryEmbedderForTests(null);
  vi.restoreAllMocks();
});

async function setup() {
  const { actor: admin, workspace } = await makeWorkspace(
    await makeUser("Admin"),
  );
  const { actor: viewer } = await addMember(workspace, "Viewer", "viewer");
  const model = conceptEmbedder();
  setQueryEmbedderForTests(model);
  /** Records a solution and embeds it (as the worker would), unless told not to. */
  const solution = async (
    title: string,
    options: { embedWith?: typeof model | null; actor?: Actor } = {},
  ) => {
    const actor = options.actor ?? admin;
    const saved = await recordSolution(actor, {
      title,
      symptoms: title,
      fix: "x",
    });
    const embedWith =
      options.embedWith === undefined ? model : options.embedWith;
    if (embedWith) {
      await embedRow(
        { kind: "solution", workspaceId: actor.workspaceId, id: saved.id },
        embedWith,
      );
    }
    return saved;
  };
  const search = (q: string, actor: Actor = viewer) =>
    searchSolutions(actor, { q });
  return { admin, viewer, workspace, model, solution, search };
}

const titles = (result: { items: { title: string }[] }) =>
  result.items.map((item) => item.title);

describe("searchSolutions, by keywords and meaning", () => {
  it("finds by meaning a solution that shares no word with the query", async () => {
    const { solution, search } = await setup();
    await solution("Postgres pool exhausted");
    await solution("Disk full on replica");

    const result = await search("database connections");
    expect(result.byMeaning).toBe("used");
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      title: "Postgres pool exhausted",
      match: { by: "meaning", similarity: expect.any(Number) },
    });
    expect(result.items[0]?.match.similarity).toBeGreaterThan(0.4);
  });

  it("found by words and meaning ranks above found by one; each says how it matched", async () => {
    const { solution, search } = await setup();
    await solution("Database connections refused");
    await solution("Postgres pool exhausted");
    // Not embedded yet (its job has not run): keywords only.
    await solution("Pool size raised", { embedWith: null });

    const result = await search("pool");
    expect(result.items.map((item) => [item.title, item.match.by])).toEqual([
      ["Postgres pool exhausted", "both"],
      // Equal score (rank 2 in one list each): newest first.
      ["Pool size raised", "keywords"],
      ["Database connections refused", "meaning"],
    ]);
  });

  it("nothing related: nothing found, not the nearest rows anyway", async () => {
    const { solution, search } = await setup();
    await solution("Postgres pool exhausted");
    await solution("Disk full on replica");
    expect((await search("kubernetes ingress annotations")).items).toEqual([]);
  });

  it("only common words: searched by meaning; without it, a message", async () => {
    const { solution, search, admin } = await setup();
    await solution("Checkout unreachable during the outage");
    expect(titles(await search("why is it down again"))).toEqual([
      "Checkout unreachable during the outage",
    ]);

    setQueryEmbedderForTests(null);
    const error = await search("why is it down again").catch((e) => e);
    expect(error).toBeInstanceOf(ValidationFailed);
    expect(error.fieldErrors.q).toMatch(/too common/);
    void admin;
  });

  it("OpenRouter down: the search still answers, by keywords, and says so", async () => {
    const { solution, search, model } = await setup();
    await solution("Postgres pool exhausted");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    model.failing = true;

    const result = await search("postgres pool");
    expect(result.byMeaning).toBe("unavailable");
    expect(titles(result)).toEqual(["Postgres pool exhausted"]);
    expect(String(errors.mock.calls[0]?.[0])).toMatch(
      /^Search by meaning unavailable for one search: OpenRouter answered 503/,
    );
    expect(JSON.stringify(errors.mock.calls)).not.toMatch(/postgres pool/);
  });

  it("no key in this process: keywords only, byMeaning off", async () => {
    const { solution, search } = await setup();
    await solution("Postgres pool exhausted");
    setQueryEmbedderForTests(null);
    const result = await search("pool");
    expect(result.byMeaning).toBe("off");
    expect(result.items[0]?.match).toEqual({
      by: "keywords",
      similarity: null,
    });
  });

  it("embeddings from another model are not compared", async () => {
    const { solution, search } = await setup();
    await solution("Postgres pool exhausted", {
      embedWith: conceptEmbedder("old/model"),
    });
    expect((await search("database connections")).items).toEqual([]);
  });

  it("another workspace's solutions never match, by words or meaning", async () => {
    const { solution, search, viewer, model } = await setup();
    const other = await makeWorkspace(await makeUser("Other"));
    await solution("Postgres pool exhausted", { actor: other.actor });
    expect((await search("pool")).items).toEqual([]);
    expect((await search("database connections")).items).toEqual([]);
    // The fused query itself, not only the rows read after it (which filter again): another
    // workspace's rows must not even take places in the ranking.
    const hits = await fusedSearch(getDb(), solutions, viewer.workspaceId, {
      text: "pool",
      meaning: {
        vector: await model.embed("database connections"),
        model: model.model,
      },
      maxDistance: 2,
      limit: 10,
    });
    expect(hits).toEqual([]);
  });

  it("the query is masked before it is sent", async () => {
    const { search, model } = await setup();
    await search(
      "pool exhausted for ana@acme.test via postgres://app:hunter2@db:5432",
    );
    expect(model.texts.at(-1)).toBe(
      "pool exhausted for [email] via postgres://[credentials]@db:5432",
    );
  });
});

describe("searchSimilarIncidents", () => {
  async function incidents() {
    const base = await setup();
    const incident = async (title: string, embed = true) => {
      const saved = await createIncident(base.admin, {
        title,
        severity: "SEV2",
      });
      if (embed) {
        await embedRow(
          {
            kind: "incident",
            workspaceId: base.workspace.id,
            id: saved.id,
          },
          base.model,
        );
      }
      return saved;
    };
    return { ...base, incident };
  }

  it("by incident: the closest others in meaning, with the solutions recorded on them", async () => {
    const { incident, admin, viewer } = await incidents();
    const current = await incident("Postgres connections exhausted");
    const earlier = await incident("Database pool saturated");
    await incident("Disk full on replica");
    const fix = await recordSolution(admin, {
      incidentId: earlier.id,
      title: "Raised the pool",
      symptoms: "slots",
      fix: "DB_POOL_SIZE=50",
    });

    const result = await searchSimilarIncidents(viewer, {
      incidentId: current.id,
    });
    expect(result.byMeaning).toBe("used");
    expect(result.items).toEqual([
      expect.objectContaining({
        id: earlier.id,
        title: "Database pool saturated",
        status: "investigating",
        match: { by: "meaning", similarity: expect.any(Number) },
        solutions: [{ id: fix.id, title: "Raised the pool" }],
      }),
    ]);
  });

  it("an incident not embedded yet is embedded for the search; without a model, nothing", async () => {
    const { incident, viewer, model } = await incidents();
    const current = await incident("Postgres connections exhausted", false);
    await incident("Database pool saturated");
    const before = model.texts.length;
    const result = await searchSimilarIncidents(viewer, {
      incidentId: current.id,
    });
    expect(model.texts.slice(before)).toEqual([
      "Postgres connections exhausted",
    ]);
    expect(titles(result)).toEqual(["Database pool saturated"]);

    setQueryEmbedderForTests(null);
    expect(
      await searchSimilarIncidents(viewer, { incidentId: current.id }),
    ).toEqual({ items: [], byMeaning: "off" });
  });

  it("by words: keywords and meaning, like a solution search", async () => {
    const { incident, viewer } = await incidents();
    await incident("Database pool saturated");
    await incident("Disk full on replica");
    const result = await searchSimilarIncidents(viewer, {
      q: "postgres connections",
    });
    expect(titles(result)).toEqual(["Database pool saturated"]);
  });

  it("another workspace's incident is NotFound; incidentId or q, exactly one", async () => {
    const { viewer } = await incidents();
    const other = await makeWorkspace(await makeUser("Other"));
    const theirs = await createIncident(other.actor, {
      title: "Theirs",
      severity: "SEV2",
    });
    await expect(
      searchSimilarIncidents(viewer, { incidentId: theirs.id }),
    ).rejects.toBeInstanceOf(NotFound);
    for (const input of [{}, { incidentId: theirs.id, q: "pool" }]) {
      const error = await searchSimilarIncidents(viewer, input).catch((e) => e);
      expect(error).toBeInstanceOf(ValidationFailed);
      expect(error.fieldErrors.incidentId).toMatch(/incidentId .* or q/);
    }
  });
});

describe("the HNSW index", () => {
  it("answers the nearest-rows half of the query", async () => {
    const { workspace, admin } = await setup();
    // Random vectors. On a table this small the planner rightly reads the workspace's rows
    // and sorts them by exact distance (the workspace's btree index, then a Sort): exact, and
    // cheap. It is told not to (no Seq Scan, no Sort), so the only cheap way left is the
    // index's own distance order: the question is whether this query can use HNSW at all
    // (operator class, ORDER BY distance LIMIT, with the workspace and model filter).
    await getDb().execute(sql`
      INSERT INTO solutions (id, workspace_id, title, symptoms, fix, created_by_user_id,
                             embedding, embedding_model)
      SELECT gen_random_uuid(), ${workspace.id}, 'Solution ' || i, 'x', 'y', ${admin.id},
             ARRAY(SELECT random() - 0.5 + i * 0 FROM generate_series(1, 1024))::vector,
             'test/concepts'
      FROM generate_series(1, 300) AS i`);
    const vector = Array.from({ length: 1024 }, (_, i) => (i % 7) / 7 - 0.4);
    const plan = await getDb().transaction(async (tx) => {
      await allowFilteredVectorSearch(tx);
      await tx.execute(sql`SET LOCAL enable_seqscan = off`);
      await tx.execute(sql`SET LOCAL enable_sort = off`);
      const { rows } = await tx.execute(
        sql`EXPLAIN (FORMAT TEXT) ${fusedSearchQuery(solutions, workspace.id, {
          meaning: { vector, model: "test/concepts" },
          maxDistance: 2,
          limit: 10,
        })}`,
      );
      return rows
        .map((r) => (r as { "QUERY PLAN": string })["QUERY PLAN"])
        .join("\n");
    });
    expect(plan).toMatch(
      /Index Scan using solutions_embedding_idx on solutions/,
    );
    expect(plan).toMatch(/Order By: \(embedding <=> /);
  });
});
