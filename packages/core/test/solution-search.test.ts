// Keyword search over solutions (step 5.2, learning/fts/learn.md): what matches, in which order,
// what is refused, and that the GIN index is what finds the matches. Real Postgres.

import { solutions } from "@incidex/db";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Actor } from "../src/actor";
import { getDb } from "../src/db";
import { fusedSearchQuery } from "../src/embeddings/data";
import { ValidationFailed } from "../src/errors";
import { keywordText } from "../src/solutions/keywords";
import {
  deleteSolution,
  recordSolution,
  searchSolutions as search,
  updateSolution,
} from "../src/solutions/service";

/** The results alone. Embeddings are off in tests unless one sets a model (5.4's tests do). */
const searchSolutions = async (actor: Actor, input: unknown) =>
  (await search(actor, input)).items;

import { addMember, makeAgent, makeUser, makeWorkspace } from "./helpers";

async function setup() {
  const adminUser = await makeUser("Admin");
  const { actor: admin, workspace } = await makeWorkspace(adminUser);
  const { actor: viewer } = await addMember(workspace, "Viewer", "viewer");
  const record = (fields: Record<string, unknown>) =>
    recordSolution(admin, {
      title: "A solution",
      symptoms: "Something failed",
      fix: "Something was changed",
      ...fields,
    });
  return { admin, viewer, workspace, record };
}

const titles = (rows: { title: string }[]) => rows.map((r) => r.title);

async function fieldErrors(promise: Promise<unknown>) {
  const error = await promise.catch((e) => e);
  expect(error).toBeInstanceOf(ValidationFailed);
  return (error as ValidationFailed).fieldErrors;
}

describe("what matches", () => {
  it("finds words in every field, in any form of the word", async () => {
    const { viewer, record } = await setup();
    await record({ title: "Checkout pool exhausted" });
    await record({ symptoms: "Connections were refused by Postgres" });
    await record({ rootCause: "A cron job deleted the cache" });
    await record({ fix: "Rotated the TLS certificates" });
    await record({ title: "Tagged", tags: ["kafka"] });
    const search = async (q: string) =>
      titles(await searchSolutions(viewer, { q }));

    expect(await search("exhausting pools")).toEqual([
      "Checkout pool exhausted",
    ]);
    expect(await search("connection refused")).toHaveLength(1);
    expect(await search("cron cache")).toHaveLength(1);
    // The stemmer makes "rotation" and "rotated" one lexeme (rotat).
    expect(await search("certificate rotation")).toHaveLength(1);
    expect(await search("kafka")).toEqual(["Tagged"]);
  });

  it("needs every word; quotes make a phrase; -word leaves out", async () => {
    const { viewer, record } = await setup();
    await record({ title: "Pool exhausted in production" });
    await record({ title: "Pool exhausted in staging" });
    await record({ title: "Exhausted the pool of workers" });
    const search = async (q: string) =>
      titles(await searchSolutions(viewer, { q })).sort();

    expect(await search("pool exhausted production")).toEqual([
      "Pool exhausted in production",
    ]);
    expect(await search('"pool exhausted"')).toEqual([
      "Pool exhausted in production",
      "Pool exhausted in staging",
    ]);
    expect(await search("pool exhausted -staging")).toEqual([
      "Exhausted the pool of workers",
      "Pool exhausted in production",
    ]);
  });

  it("connection-pool also finds 'connection pool', and -word still excludes", async () => {
    const { viewer, record } = await setup();
    await record({ title: "Connection pool too small" });
    await record({ title: "Raise the connection-pool limit" });
    await record({ title: "Connection pool on staging" });
    const search = async (q: string) =>
      titles(await searchSolutions(viewer, { q })).sort();

    expect(await search("connection-pool -staging")).toEqual([
      "Connection pool too small",
      "Raise the connection-pool limit",
    ]);
  });

  it("finds error codes and identifiers as people paste them", async () => {
    const { viewer, record } = await setup();
    await record({ symptoms: "connect ECONNREFUSED 10.0.0.5:5432" });
    await record({ fix: "Set DB_POOL_SIZE=50 in v2.15" });
    for (const q of ["ECONNREFUSED", "econnrefused", "DB_POOL_SIZE", "v2.15"]) {
      expect(await searchSolutions(viewer, { q }), q).toHaveLength(1);
    }
    // Part of an identifier is not the identifier.
    expect(await searchSolutions(viewer, { q: "DB_POOL" })).toHaveLength(1);
    expect(await searchSolutions(viewer, { q: "POOL_DB" })).toHaveLength(0);
  });

  it("text that is not query syntax is searched as words, never an error", async () => {
    const { viewer, record } = await setup();
    await record({ title: "Pool exhausted" });
    for (const q of [
      'pool (( "unclosed',
      "pool & | !",
      "pool:*",
      "pool' OR 1=1 --",
    ]) {
      await expect(searchSolutions(viewer, { q }), q).resolves.toBeDefined();
    }
  });
});

describe("the order", () => {
  it("a match in the title comes before one in the symptoms, then the root cause, then the fix", async () => {
    const { viewer, record } = await setup();
    await record({ title: "In the fix", fix: "Redis eviction policy" });
    await record({
      title: "In the root cause",
      rootCause: "Redis eviction policy",
    });
    await record({ title: "Redis eviction policy" });
    await record({
      title: "In the symptoms",
      symptoms: "Redis eviction policy",
    });
    expect(
      titles(await searchSolutions(viewer, { q: "redis eviction" })),
    ).toEqual([
      "Redis eviction policy",
      "In the symptoms",
      "In the root cause",
      "In the fix",
    ]);
  });

  it("equal matches: newest first; limit keeps the best", async () => {
    const { viewer, record } = await setup();
    for (const n of [1, 2, 3]) await record({ title: `DNS timeout ${n}` });
    expect(titles(await searchSolutions(viewer, { q: "dns" }))).toEqual([
      "DNS timeout 3",
      "DNS timeout 2",
      "DNS timeout 1",
    ]);
    expect(await searchSolutions(viewer, { q: "dns", limit: 2 })).toHaveLength(
      2,
    );
  });

  it("returns the whole solution, and how it matched", async () => {
    const { viewer, record } = await setup();
    const saved = await record({ title: "Disk full", tags: ["disk"] });
    const result = await search(viewer, { q: "disk" });
    expect(result.byMeaning).toBe("off");
    expect(result.items).toEqual([
      { ...saved, match: { by: "keywords", similarity: null } },
    ]);
  });
});

describe("what is refused", () => {
  it("only common words, nothing, and too much: a message, not an empty list", async () => {
    const { viewer } = await setup();
    expect(
      (await fieldErrors(searchSolutions(viewer, { q: "the of and" }))).q,
    ).toMatch(/too common/);
    expect((await fieldErrors(searchSolutions(viewer, { q: "!!" }))).q).toMatch(
      /too common/,
    );
    expect((await fieldErrors(searchSolutions(viewer, { q: "  " }))).q).toMatch(
      /Enter words/,
    );
    expect(
      (await fieldErrors(searchSolutions(viewer, { q: "x".repeat(501) }))).q,
    ).toMatch(/at most 500/);
    expect(
      (await fieldErrors(searchSolutions(viewer, { q: "pool", limit: 51 })))
        .limit,
    ).toMatch(/at most 50/);
  });
});

describe("who sees what", () => {
  it("only this workspace's solutions; viewers and read-only agents may search", async () => {
    const { admin, viewer, workspace, record } = await setup();
    await record({ title: "Our memcached fix" });
    const outsider = await makeWorkspace(await makeUser("Outsider"));
    await recordSolution(outsider.actor, {
      title: "Their memcached fix",
      symptoms: "memcached",
      fix: "x",
    });
    const { actor: reader } = await makeAgent(
      workspace,
      admin.id,
      "Reader",
      "viewer",
    );

    for (const actor of [viewer, reader]) {
      expect(titles(await searchSolutions(actor, { q: "memcached" }))).toEqual([
        "Our memcached fix",
      ]);
    }
    expect(
      titles(await searchSolutions(outsider.actor, { q: "memcached" })),
    ).toEqual(["Their memcached fix"]);
  });

  it("follows edits and deletes", async () => {
    const { admin, viewer, record } = await setup();
    const saved = await record({ title: "Old words" });
    await updateSolution(admin, {
      solutionId: saved.id,
      title: "Zookeeper session expired",
      tags: "zk",
    });
    expect(await searchSolutions(viewer, { q: "old words" })).toHaveLength(0);
    expect(await searchSolutions(viewer, { q: "zookeeper" })).toHaveLength(1);
    expect(await searchSolutions(viewer, { q: "zk" })).toHaveLength(1);
    await deleteSolution(admin, { solutionId: saved.id });
    expect(await searchSolutions(viewer, { q: "zookeeper" })).toHaveLength(0);
  });
});

describe("keywordText", () => {
  it("splits a dash between letters or digits, nothing else", () => {
    expect(keywordText("connection-pool")).toBe("connection pool");
    expect(keywordText("pool -staging")).toBe("pool -staging");
    expect(keywordText("-staging pool")).toBe("-staging pool");
    expect(keywordText('"re-run the job"')).toBe('"re run the job"');
    expect(keywordText("ipv6-only v2-14")).toBe("ipv6 only v2 14");
    expect(keywordText("a - b")).toBe("a - b");
  });
});

describe("the index", () => {
  it("a search is answered from the GIN index, not by reading every row", async () => {
    const { workspace, admin } = await setup();
    // Enough rows, of a realistic size, that reading them all costs more than the index. With
    // 5,000 short rows the planner rightly reads the whole table instead (about 100 pages); on the
    // dev database it switched to the index between 5,000 and 20,000 rows with these sizes. One
    // row in 500 holds the word searched for.
    await getDb().execute(sql`
      INSERT INTO solutions (id, workspace_id, title, symptoms, fix, created_by_user_id)
      SELECT gen_random_uuid(), ${workspace.id},
             'Solution ' || i || CASE WHEN i % 500 = 0 THEN ' zookeeper' ELSE '' END,
             repeat((ARRAY['pool exhausted after deploy, requests time out ',
                           'disk full on replica, writes fail ',
                           'dns timeout resolving the api host ',
                           'tls certificate expired on the gateway '])[i % 4 + 1], 8),
             'restart the service and raise the limit', ${admin.id}
      FROM generate_series(1, 20000) AS i`);
    await getDb().execute(sql`ANALYZE solutions`);

    // The query a search runs (step 5.4's fused query), with keywords only.
    const { rows } = await getDb().execute(
      sql`EXPLAIN (ANALYZE, FORMAT JSON) ${fusedSearchQuery(solutions, workspace.id, { text: "zookeeper", maxDistance: 0.6, limit: 10 })}`,
    );
    // Every node of the plan, with the table it reads and the index it uses.
    type Node = {
      "Node Type": string;
      "Relation Name"?: string;
      "Index Name"?: string;
      Plans?: Node[];
    };
    const nodes: Node[] = [];
    const walk = (node: Node) => {
      nodes.push(node);
      for (const child of node.Plans ?? []) walk(child);
    };
    walk((rows[0] as { "QUERY PLAN": [{ Plan: Node }] })["QUERY PLAN"][0].Plan);
    expect(nodes).toContainEqual(
      expect.objectContaining({
        "Node Type": "Bitmap Index Scan",
        "Index Name": "solutions_search_idx",
      }),
    );
    expect(
      nodes.filter(
        (n) =>
          n["Node Type"] === "Seq Scan" && n["Relation Name"] === "solutions",
      ),
    ).toEqual([]);
  });
});
