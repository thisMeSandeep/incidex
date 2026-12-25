// The web list of solutions (step U.8): search as people type, filters, sorting, pages, and what
// is close in meaning beside it.
import { afterEach, describe, expect, it } from "vitest";
import { setQueryEmbedderForTests } from "../src/embeddings/query";
import { embedRow } from "../src/embeddings/service";
import { createIncident } from "../src/incidents/service";
import {
  listSolutionsPage,
  listSolutionTags,
  markSolutionUsed,
  recordSolution,
  similarSolutions,
} from "../src/solutions/service";
import { conceptEmbedder } from "./concept-embedder";
import { addMember, makeAgent, makeUser, makeWorkspace } from "./helpers";

afterEach(() => setQueryEmbedderForTests(null));

async function setup() {
  const { actor: admin, workspace } = await makeWorkspace(
    await makeUser("Ana Admin"),
  );
  const { actor: viewer } = await addMember(workspace, "Viewer", "viewer");
  const { actor: agent } = await makeAgent(workspace, admin.id, "Claude Code");
  const { id: incidentId } = await createIncident(admin, {
    title: "Checkout returns 502",
    severity: "SEV2",
  });
  const add = (title: string, more: Record<string, unknown> = {}) =>
    recordSolution(admin, { title, symptoms: "It broke", fix: "x", ...more });
  const titles = async (input: object = {}) =>
    (await listSolutionsPage(viewer, input)).items.map((item) => item.title);
  return { admin, viewer, agent, incidentId, add, titles };
}

describe("listSolutionsPage", () => {
  it("finds parts of words in every field, the author and the incident", async () => {
    const { add, agent, incidentId, titles } = await setup();
    await add("Raise the pool", {
      fix: "Set DB_POOL_SIZE=50",
      tags: "postgres",
    });
    await add("Rotate the certificate", { rootCause: "It failed to renew" });
    await recordSolution(agent, {
      incidentId,
      title: "Restart the worker",
      symptoms: "ECONNREFUSED",
      fix: "x",
    });
    expect(await titles({ q: "pool_si" })).toEqual(["Raise the pool"]);
    expect(await titles({ q: "postg raise" })).toEqual(["Raise the pool"]);
    // Another form of the word, which no part of it matches.
    expect(await titles({ q: "failing" })).toEqual(["Rotate the certificate"]);
    expect(await titles({ q: "connref" })).toEqual(["Restart the worker"]);
    expect(await titles({ q: "claude" })).toEqual(["Restart the worker"]);
    expect(await titles({ q: "checkout 50" })).toEqual(["Restart the worker"]);
    expect(await titles({ q: "%" })).toEqual([]);
    expect(await titles({ q: "nothing here" })).toEqual([]);
  });

  it("an excerpt shows a match that no column does", async () => {
    const { add, viewer } = await setup();
    await add("Raise the pool", { fix: "Set DB_POOL_SIZE=50 and redeploy" });
    const first = async (q: string) =>
      (await listSolutionsPage(viewer, { q })).items[0]?.excerpt;
    expect(await first("redeploy")).toContain("and redeploy");
    expect(await first("raise")).toBeNull();
  });

  it("filters by any of the tags, and by who wrote it", async () => {
    const { add, agent, incidentId, titles, viewer } = await setup();
    await add("A", { tags: "postgres, pool" });
    await add("B", { tags: "tls" });
    await recordSolution(agent, {
      incidentId,
      title: "C",
      symptoms: "x",
      fix: "x",
      tags: ["postgres"],
    });
    const byTitle = { sort: "title", order: "asc" };
    expect(await titles({ tags: ["pool", "tls"], ...byTitle })).toEqual([
      "A",
      "B",
    ]);
    expect(await titles({ writers: ["agent"] })).toEqual(["C"]);
    expect(await titles({ writers: ["human"], ...byTitle })).toEqual([
      "A",
      "B",
    ]);
    expect(
      await titles({ writers: ["human", "agent"], ...byTitle }),
    ).toHaveLength(3);
    expect(await listSolutionTags(viewer)).toEqual([
      { tag: "postgres", count: 2 },
      { tag: "pool", count: 1 },
      { tag: "tls", count: 1 },
    ]);
  });

  it("sorts by any column, without an incident always last", async () => {
    const { add, admin, incidentId, titles } = await setup();
    await add("b first");
    const used = await add("A second", { incidentId });
    await markSolutionUsed(admin, { solutionId: used.id, incidentId });
    expect(await titles()).toEqual(["A second", "b first"]);
    expect(await titles({ sort: "title", order: "asc" })).toEqual([
      "A second",
      "b first",
    ]);
    expect(await titles({ sort: "used", order: "asc" })).toEqual([
      "b first",
      "A second",
    ]);
    for (const order of ["asc", "desc"]) {
      expect(await titles({ sort: "incident", order })).toEqual([
        "A second",
        "b first",
      ]);
    }
  });

  it("pages with a total; past the end is the last page", async () => {
    const { add, viewer } = await setup();
    for (const title of ["1", "2", "3"]) await add(title);
    const page = await listSolutionsPage(viewer, { page: 9, limit: 2 });
    expect(page).toMatchObject({ total: 3, page: 2, pages: 2 });
    expect(page.items.map((item) => item.title)).toEqual(["1"]);
  });

  it("another workspace's solutions and tags are not there", async () => {
    const { add } = await setup();
    await add("Ours", { tags: "ours" });
    const { actor: stranger } = await makeWorkspace(await makeUser("Eve"));
    expect((await listSolutionsPage(stranger, { q: "ours" })).total).toBe(0);
    expect(await listSolutionTags(stranger)).toEqual([]);
  });
});

describe("similarSolutions", () => {
  it("adds what the words do not find on any page, within the filters", async () => {
    const { add, admin, viewer } = await setup();
    const model = conceptEmbedder();
    setQueryEmbedderForTests(model);
    for (const [title, tags] of [
      ["Postgres pool exhausted", "db"],
      ["Database slots used up", "other"],
      ["Disk full", ""],
    ] as const) {
      const { id } = await add(title, { symptoms: title, tags });
      await embedRow(
        { kind: "solution", workspaceId: admin.workspaceId, id },
        model,
      );
    }
    const found = async (input: object) =>
      (await similarSolutions(viewer, input)).items.map((item) => item.title);
    // "postgres" is in the list by its word.
    expect(await found({ q: "postgres" })).toEqual(["Database slots used up"]);
    expect((await found({ q: "connections" })).sort()).toEqual([
      "Database slots used up",
      "Postgres pool exhausted",
    ]);
    expect(await found({ q: "connections", tags: ["db"] })).toEqual([
      "Postgres pool exhausted",
    ]);
    expect(await found({ q: "connections", writers: ["agent"] })).toEqual([]);
  });

  it("says when meaning is off or unavailable, and finds nothing", async () => {
    const { add, viewer } = await setup();
    await add("Postgres pool exhausted");
    expect(await similarSolutions(viewer, { q: "database" })).toEqual({
      items: [],
      byMeaning: "off",
    });
    const model = conceptEmbedder();
    model.failing = true;
    setQueryEmbedderForTests(model);
    expect(await similarSolutions(viewer, { q: "database" })).toEqual({
      items: [],
      byMeaning: "unavailable",
    });
  });
});
