// The draft in a live document (step 6.4), on a real Hocuspocus instance, without sockets.
import { Hocuspocus } from "@hocuspocus/server";
import type { DraftDocument } from "@incidex/core";
import { POSTMORTEM_DRAFTS } from "@incidex/shared";
import { afterEach, expect, test } from "vitest";
import * as Y from "yjs";
import { openDraftDocument } from "../src/draft-document";

const NAME = "postmortem";
let drafts: DraftDocument[] = [];
afterEach(async () => {
  await Promise.all(drafts.map((d) => d.close()));
  drafts = [];
});

/** A document someone has open (so it stays in memory), and drafts on it. */
async function setup(before: (doc: Y.Doc) => void = () => {}) {
  const instance = new Hocuspocus({ quiet: true });
  const person = await instance.openDirectConnection(NAME);
  const doc = person.document as unknown as Y.Doc;
  before(doc);
  const open = async () => {
    const draft = await openDraftDocument(instance, NAME);
    drafts.push(draft);
    return draft;
  };
  return { doc, open, draft: await open() };
}

const xml = (doc: Y.Doc, field: string) => doc.getXmlFragment(field).toString();
const paragraph = (text: string, attributes: object = {}) => {
  const element = new Y.XmlElement("paragraph");
  const content = new Y.XmlText();
  if (text) content.insert(0, text, attributes);
  element.insert(0, [content]);
  return element;
};
const marked = (doc: Y.Doc) => [...doc.getMap(POSTMORTEM_DRAFTS).keys()];
const block = (kind: "paragraph" | "bullet") =>
  ({ type: "block", block: kind }) as const;
const text = (value: string) => ({ type: "text", text: value }) as const;

test("writes paragraphs, one list of bullets, and links, all marked as AI's", async () => {
  const { doc, draft } = await setup();
  expect(await draft.begin()).toHaveLength(7);
  expect(marked(doc)).toHaveLength(7);
  draft.write("summary", [
    block("paragraph"),
    text("It failed ("),
    { type: "event", eventId: "e1", text: "14:03 UTC" },
    text(")."),
    block("bullet"),
    text("One"),
  ]);
  draft.write("summary", [block("bullet"), text("Two")]);
  await draft.finish("summary");
  const [first, list, ...rest] = doc.getXmlFragment("summary").toArray();
  expect(rest).toEqual([]);
  expect(((first as Y.XmlElement).get(0) as Y.XmlText).toDelta()).toEqual([
    { insert: "It failed (", attributes: { aiGenerated: {} } },
    {
      insert: "14:03 UTC",
      attributes: { aiGenerated: {}, eventRef: { eventId: "e1" } },
    },
    { insert: ").", attributes: { aiGenerated: {} } },
  ]);
  expect((list as Y.XmlElement).nodeName).toBe("bulletList");
  expect((list as Y.XmlElement).length).toBe(2);
  expect(marked(doc)).not.toContain("summary");
});

test("leaves sections with a person's text alone, and fills one with only empty paragraphs", async () => {
  const { doc, draft } = await setup((doc) => {
    doc.getXmlFragment("summary").push([paragraph("Ours.")]);
    doc.getXmlFragment("impact").push([paragraph("")]);
    doc.getXmlFragment("wentWell").push([new Y.XmlElement("horizontalRule")]);
  });
  const fields = await draft.begin();
  expect(fields).not.toContain("summary");
  expect(fields).not.toContain("wentWell");
  expect(fields).toContain("impact");
  draft.write("summary", [text("Never")]);
  draft.write("impact", [block("paragraph"), text("Some")]);
  await draft.finish("impact");
  expect(xml(doc, "summary")).toBe("<paragraph>Ours.</paragraph>");
  expect(doc.getXmlFragment("impact").length).toBe(1);
});

test("a discarded section is empty again, except what a person edited or checked", async () => {
  const { doc, draft } = await setup();
  await draft.begin();
  for (const field of ["summary", "impact"] as const) {
    draft.write(field, [
      block("paragraph"),
      text("Kept"),
      block("paragraph"),
      text("Half"),
    ]);
  }
  await draft.finish("actionItems"); // flushes
  const kept = doc.getXmlFragment("impact").get(0) as Y.XmlElement;
  (kept.get(0) as Y.XmlText).format(0, 4, { aiGenerated: null });
  await draft.discard("summary");
  await draft.discard("impact");
  draft.write("summary", [text("late")]);
  await draft.finish("wentWell");
  expect(doc.getXmlFragment("summary").length).toBe(0);
  expect(xml(doc, "impact")).toBe("<paragraph>Kept</paragraph>");
  expect(marked(doc)).not.toContain("summary");
});

test("an interrupted draft's half-written section is written again from the start", async () => {
  const { doc, open, draft } = await setup();
  await draft.begin();
  draft.write("summary", [block("paragraph"), text("Whole.")]);
  await draft.finish("summary");
  draft.write("impact", [block("paragraph"), text("Hal")]);
  await draft.close();
  drafts = [];
  expect(xml(doc, "impact")).toContain("Hal");
  expect(marked(doc)).toContain("impact");

  const again = await open();
  const fields = await again.begin();
  expect(fields).toContain("impact");
  expect(fields).not.toContain("summary");
  expect(doc.getXmlFragment("impact").length).toBe(0);
});

test("goes on in a new paragraph when someone deletes the one being written", async () => {
  const { doc, draft } = await setup();
  await draft.begin();
  draft.write("summary", [block("bullet"), text("One")]);
  await draft.finish("impact"); // flushes
  doc.getXmlFragment("summary").delete(0, 1);
  draft.write("summary", [text(" two"), block("bullet"), text("Three")]);
  await draft.finish("summary");
  expect(xml(doc, "summary")).toMatch(/ two.*bulletlist.*Three/i);
});
