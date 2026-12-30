// Publishing a postmortem and finding incidents by it (step 8.2).
import { incidents } from "@incidex/db";
import { documentName, POSTMORTEM_DRAFTS } from "@incidex/shared";
import { postmortemBody } from "@incidex/shared/postmortem-markdown";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { Actor } from "../src/actor";
import { getDb } from "../src/db";
import { storeDocument } from "../src/documents/service";
import { findMissing } from "../src/embeddings/data";
import { setQueryEmbedderForTests } from "../src/embeddings/query";
import { embedRow } from "../src/embeddings/service";
import { Conflict, Forbidden, NotFound } from "../src/errors";
import {
  createIncident,
  deleteIncident,
  listIncidents,
  listIncidentsPage,
  searchSimilarIncidents,
  updateIncident,
} from "../src/incidents/service";
import {
  publishedPostmortem,
  publishPostmortem,
  unpublishPostmortem,
} from "../src/postmortem/publish";
import { closeRedis } from "../src/redis";
import { conceptEmbedder } from "./concept-embedder";
import { addMember, makeAgent, makeUser, makeWorkspace } from "./helpers";

beforeEach(() => setQueryEmbedderForTests(null));
afterEach(() => setQueryEmbedderForTests(undefined));
afterAll(closeRedis);

const CAUSE = "The refund batch used up the connection pool.";

async function setup() {
  const ana = await makeUser("Ana");
  const { actor: admin, workspace } = await makeWorkspace(ana);
  const { id: incidentId } = await createIncident(admin, {
    title: "Checkout returns 500",
    severity: "SEV2",
  });
  await updateIncident(admin, { incidentId, status: "resolved" });
  const doc = new Y.Doc();
  const body = () => postmortemBody((field) => doc.getXmlFragment(field));
  /** Types into the summary, and saves unless told not to. */
  const write = async (text: string, save = true) => {
    const fragment = doc.getXmlFragment("summary");
    fragment.delete(0, fragment.length);
    const paragraph = new Y.XmlElement("paragraph");
    if (text) paragraph.insert(0, [new Y.XmlText(text)]);
    fragment.insert(0, [paragraph]);
    if (save) await store();
  };
  const store = () =>
    storeDocument(
      documentName({
        workspaceId: workspace.id,
        incidentId,
        kind: "postmortem",
      }),
      Y.encodeStateAsUpdate(doc),
    );
  const publish = (version = 0, actor: Actor = admin) =>
    publishPostmortem(actor, { incidentId, version, body: body() });
  const published = () => publishedPostmortem(admin, { incidentId });
  const found = async (q: string) =>
    (await listIncidents(admin, { q })).items.map(({ id }) => id);
  const target = {
    kind: "postmortem" as const,
    workspaceId: workspace.id,
    id: incidentId,
  };
  return {
    ana,
    admin,
    workspace,
    incidentId,
    doc,
    body,
    write,
    store,
    publish,
    published,
    found,
    target,
  };
}

const reason = (promise: Promise<unknown>) =>
  promise.then(
    () => "no error",
    (error) => (error instanceof Conflict ? error.reason : error),
  );

describe("publishPostmortem", () => {
  it("publishes what the person sees, and search finds that copy only", async () => {
    const { write, publish, published, body, found, incidentId } =
      await setup();
    await write(CAUSE);
    expect(await found("connection pool")).toEqual([]);
    await publish();
    expect(await published()).toMatchObject({
      version: 1,
      publishedByName: "Ana",
      body: body(),
    });
    // One word from the title, one from the postmortem.
    expect(await found("checkout refund")).toEqual([incidentId]);

    await write("A disk was full.");
    expect(await found("disk")).toEqual([]);
    await publish(1);
    expect(await found("disk")).toEqual([incidentId]);
    expect(await found("refund")).toEqual([]);
    expect((await published())?.version).toBe(2);
  });

  it("section titles do not make every postmortem match", async () => {
    const { write, publish, found } = await setup();
    await write(CAUSE);
    await publish();
    expect(await found("impact")).toEqual([]);
  });

  it("waits for the save: neither lost words nor deleted ones", async () => {
    const { write, publish, store } = await setup();
    await write(`${CAUSE} The password is hunter2.`);
    await write(CAUSE, false);
    expect(await reason(publish())).toBe("not_saved_yet");
    await store();
    expect(await reason(publish())).toBe("no error");
  });

  it("takes the text as a form sends it, with other line breaks", async () => {
    const { write, body, admin, incidentId, published } = await setup();
    await write(CAUSE);
    await publishPostmortem(admin, {
      incidentId,
      version: "0",
      body: body().replaceAll("\n", "\r\n"),
    });
    expect((await published())?.version).toBe(1);
  });

  it("refuses an empty one, one being written, and an open incident", async () => {
    const { write, publish, doc, store, admin, incidentId, published } =
      await setup();
    expect(await reason(publish())).toBe("empty");
    await write("");
    expect(await reason(publish())).toBe("empty");
    await write(CAUSE);
    doc
      .getMap(POSTMORTEM_DRAFTS)
      .set("impact", { startedAt: Date.now(), replaces: false });
    await store();
    expect(await reason(publish())).toBe("draft_running");
    doc.getMap(POSTMORTEM_DRAFTS).delete("impact");
    await store();
    await publish();
    await updateIncident(admin, { incidentId, status: "investigating" });
    expect(await reason(publish(1))).toBe("incident_not_resolved");
    // What was published stays.
    expect((await published())?.version).toBe(1);
  });

  it("two people at once: one wins, the other is told", async () => {
    const { write, publish } = await setup();
    await write(CAUSE);
    const first = await Promise.all([reason(publish()), reason(publish())]);
    expect(first.sort()).toEqual(["no error", "published_changed"]);
    const again = await Promise.all([reason(publish(1)), reason(publish(1))]);
    expect(again.sort()).toEqual(["no error", "published_changed"]);
  });

  it("not for viewers, agents or other workspaces", async () => {
    const { write, publish, workspace, ana, incidentId } = await setup();
    await write(CAUSE);
    const { actor: viewer } = await addMember(workspace, "Vic", "viewer");
    const { actor: agent } = await makeAgent(workspace, ana.id, "Claude");
    const { actor: other } = await makeWorkspace(await makeUser("Oto"));
    await expect(publish(0, viewer)).rejects.toThrow(Forbidden);
    await expect(publish(0, agent)).rejects.toThrow(Forbidden);
    await expect(publish(0, other)).rejects.toThrow(NotFound);
    await publish();
    expect(await publishedPostmortem(other, { incidentId })).toBeNull();
    await unpublishPostmortem(other, { incidentId, version: 1 });
    await expect(
      unpublishPostmortem(agent, { incidentId, version: 1 }),
    ).rejects.toThrow(Forbidden);
    expect((await publishedPostmortem(viewer, { incidentId }))?.version).toBe(
      1,
    );
  });
});

describe("unpublishPostmortem", () => {
  it("takes it out of search; twice is fine; a newer version is not taken back", async () => {
    const { write, publish, published, found, admin, incidentId } =
      await setup();
    await write(CAUSE);
    await publish();
    await publish(1);
    const unpublish = (version: number) =>
      unpublishPostmortem(admin, { incidentId, version });
    expect(await reason(unpublish(1))).toBe("published_changed");
    await unpublish(2);
    await unpublish(2);
    expect(await published()).toBeNull();
    expect(await found("refund")).toEqual([]);
    await publish();
    await deleteIncident(admin, { incidentId });
    expect(await published()).toBeNull();
  });
});

describe("search", () => {
  it("the web list says where in the postmortem it matched", async () => {
    const { write, publish, admin } = await setup();
    await write(CAUSE);
    await publish();
    const page = async (q: string) =>
      (await listIncidentsPage(admin, { q })).items[0];
    expect((await page("pools"))?.postmortemExcerpt).toContain(
      "connection pool",
    );
    expect((await page("checkout"))?.postmortemExcerpt).toBeNull();
    expect((await listIncidentsPage(admin, { q: "refund" })).total).toBe(1);
  });

  it("by meaning, once each incident, with the better of its two texts", async () => {
    const { write, publish, admin, workspace, incidentId, target } =
      await setup();
    const model = conceptEmbedder();
    setQueryEmbedderForTests(model);
    await write(CAUSE);
    await publish();
    expect(await embedRow(target, model)).toBe("stored");
    expect(await embedRow(target, model)).toBe("current");
    await embedRow(
      { kind: "incident", workspaceId: workspace.id, id: incidentId },
      model,
    );
    const result = await searchSimilarIncidents(admin, {
      q: "postgres slots",
    });
    expect(result.items).toMatchObject([
      {
        id: incidentId,
        hasPublishedPostmortem: true,
        match: { by: "meaning" },
      },
    ]);
    // Found by its own title as well: still one result.
    const both = await searchSimilarIncidents(admin, {
      q: "checkout connection",
    });
    expect(both.items).toHaveLength(1);
    expect(both.items[0]?.match.by).toBe("both");
    // Not itself, also not through its postmortem.
    expect((await searchSimilarIncidents(admin, { incidentId })).items).toEqual(
      [],
    );
  });

  it("a new version is embedded again, by its job or the sweep", async () => {
    const { write, publish, target } = await setup();
    const model = conceptEmbedder();
    await write(CAUSE);
    await publish();
    await embedRow(target, model);
    const missing = async () =>
      (await findMissing(getDb(), model.model, -60, 1_000)).filter(
        (row) => row.kind === "postmortem" && row.id === target.id,
      );
    expect(await missing()).toEqual([]);
    await write("A disk was full.");
    await publish(1);
    expect(await missing()).toEqual([target]);
    // Replaced while the model was answering: the old meaning is not stored.
    const slow = {
      model: model.model,
      embed: async (text: string) => {
        await write(CAUSE);
        await publish(2);
        return model.embed(text);
      },
    };
    expect(await embedRow(target, slow)).toBe("changed");
    expect(await missing()).toEqual([target]);
  });

  it("keeps the title it was published with", async () => {
    const { write, publish, incidentId, found } = await setup();
    await write(CAUSE);
    await publish();
    await getDb()
      .update(incidents)
      .set({ title: "Payments down" })
      .where(eq(incidents.id, incidentId));
    expect(await found("payments")).toEqual([incidentId]);
    expect(await found("checkout refund")).toEqual([incidentId]);
  });
});
