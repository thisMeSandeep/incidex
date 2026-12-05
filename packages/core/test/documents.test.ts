import { randomUUIDv7 } from "node:crypto";
import { documentName, parseDocumentName, userColor } from "@incidex/shared";
import { describe, expect, it } from "vitest";
import { loadDocument, storeDocument } from "../src/documents/service";
import { NotFound } from "../src/errors";
import { createIncident } from "../src/incidents/service";
import { makeUser, makeWorkspace } from "./helpers";
import { deleteIncidentRow } from "./testing";

async function setup() {
  const { actor, workspace } = await makeWorkspace(await makeUser("Ana"));
  const { id: incidentId } = await createIncident(actor, {
    title: "Checkout returns 500",
    severity: "SEV2",
  });
  const ref = {
    workspaceId: workspace.id,
    incidentId,
    kind: "notes",
  } as const;
  return { workspace, incidentId, ref, name: documentName(ref) };
}

const bytes = (...values: number[]) => new Uint8Array(values);

describe("document names", () => {
  it("parse back to what they were built from", () => {
    const ref = {
      workspaceId: randomUUIDv7(),
      incidentId: randomUUIDv7(),
      kind: "notes",
    } as const;
    expect(parseDocumentName(documentName(ref))).toEqual(ref);
  });

  it.each([
    ["empty", ""],
    ["not a path", "notes"],
    ["unknown kind", "W/incidents/I/postmortem"],
    ["another collection", "W/agents/I/notes"],
    ["trailing slash", "W/incidents/I/notes/"],
    ["extra part", "W/incidents/I/notes/x"],
    ["ids in capitals", "W!/incidents/I/notes"],
    ["not ids", "w/incidents/i/notes"],
  ])("refuse %s", (_, pattern) => {
    const w = randomUUIDv7();
    const i = randomUUIDv7();
    const name = pattern
      .replace("W!", w.toUpperCase())
      .replace("W", w)
      .replace("I", i);
    expect(parseDocumentName(name)).toBeUndefined();
  });
});

describe("cursor colours", () => {
  it("are the same for the same user, valid for the editor, and spread over the palette", () => {
    const ids = Array.from({ length: 200 }, () => randomUUIDv7());
    for (const id of ids) {
      expect(userColor(id)).toBe(userColor(id));
      // CollaborationCaret only accepts #rrggbb; anything else becomes transparent.
      expect(userColor(id)).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(new Set(ids.map(userColor)).size).toBe(10);
  });
});

describe("loadDocument and storeDocument", () => {
  it("load null for a document never saved", async () => {
    const { name } = await setup();
    expect(await loadDocument(name)).toBeNull();
  });

  it("store the bytes exactly, and a second save replaces the first", async () => {
    const { name } = await setup();
    await storeDocument(name, bytes(1, 2, 3));
    expect(await loadDocument(name)).toEqual(bytes(1, 2, 3));
    await storeDocument(name, bytes(0, 255, 7, 9));
    expect(await loadDocument(name)).toEqual(bytes(0, 255, 7, 9));
  });

  it("store a slice of a larger buffer as only that slice", async () => {
    const { name } = await setup();
    const big = bytes(9, 9, 1, 2, 9);
    await storeDocument(name, big.subarray(2, 4));
    expect(await loadDocument(name)).toEqual(bytes(1, 2));
  });

  it("refuse names that are not document names, before any query", async () => {
    await expect(loadDocument("not-a-document")).rejects.toThrow(NotFound);
    await expect(storeDocument("x/y", bytes(1))).rejects.toThrow(NotFound);
  });

  it("refuse an unknown incident, and store nothing for it", async () => {
    const { workspace } = await setup();
    const name = documentName({
      workspaceId: workspace.id,
      incidentId: randomUUIDv7(),
      kind: "notes",
    });
    await expect(loadDocument(name)).rejects.toThrow(NotFound);
    await expect(storeDocument(name, bytes(1))).rejects.toThrow(NotFound);
  });

  it("refuse another workspace's incident, in both directions", async () => {
    const { incidentId, name } = await setup();
    const other = await setup();
    // Our incident under the other workspace's id: the composite key refuses it.
    const wrong = documentName({
      workspaceId: other.workspace.id,
      incidentId,
      kind: "notes",
    });
    await expect(loadDocument(wrong)).rejects.toThrow(NotFound);
    await expect(storeDocument(wrong, bytes(1))).rejects.toThrow(NotFound);
    expect(await loadDocument(name)).toBeNull();
  });

  it("refuse a save after the incident is deleted, and the document goes with it", async () => {
    const { workspace, incidentId, name } = await setup();
    await storeDocument(name, bytes(1));
    await deleteIncidentRow(workspace.id, incidentId);
    await expect(loadDocument(name)).rejects.toThrow(NotFound);
    // NotFound, not a raw database error: the realtime server stops retrying on it.
    await expect(storeDocument(name, bytes(2))).rejects.toThrow(NotFound);
  });
});
