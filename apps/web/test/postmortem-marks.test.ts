// The postmortem's marks as they are saved: attributes in the Yjs document (step 6.3). The
// postmortem job (6.4) writes these attributes itself, so their names and shapes are checked.
import { getSchema } from "@tiptap/core";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import {
  prosemirrorToYXmlFragment,
  ySyncPluginKey,
  yXmlFragmentToProseMirrorRootNode,
} from "@tiptap/y-tiptap";
import { describe, expect, test } from "vitest";
import * as Y from "yjs";
import {
  sectionNotes,
  sectionStates,
} from "../app/(app)/w/[slug]/incidents/[id]/postmortem/section-states";
import {
  AiGenerated,
  clearAiOnEdit,
  EventRef,
  hasAiText,
  linkStops,
} from "../app/(app)/w/[slug]/incidents/[id]/postmortem-marks";

const schema = getSchema([StarterKit, EventRef, AiGenerated]);
const eventId = "0198c0de-0000-7000-8000-000000000001";

/** One paragraph whose text carries these attributes, as another writer could save it. */
function saved(text: string, attributes: Record<string, unknown>) {
  const fragment = new Y.Doc().getXmlFragment("summary");
  const paragraph = new Y.XmlElement("paragraph");
  const content = new Y.XmlText();
  content.insert(0, text, attributes);
  paragraph.insert(0, [content]);
  fragment.insert(0, [paragraph]);
  return fragment;
}

/** What the editor makes of it. */
const shown = (fragment: Y.XmlFragment) =>
  yXmlFragmentToProseMirrorRootNode(fragment, schema).toJSON().content[0]
    .content;

describe("postmortem marks", () => {
  test("are saved as eventRef: { eventId } and aiGenerated: {}", () => {
    const node = schema.nodeFromJSON({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Rolled back",
              marks: [
                { type: "eventRef", attrs: { eventId } },
                { type: "aiGenerated" },
              ],
            },
          ],
        },
      ],
    });
    const fragment = new Y.Doc().getXmlFragment("summary");
    prosemirrorToYXmlFragment(node, fragment);
    const text = (fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText;
    expect(text.toDelta()).toEqual([
      {
        insert: "Rolled back",
        attributes: { eventRef: { eventId }, aiGenerated: {} },
      },
    ]);
    expect(yXmlFragmentToProseMirrorRootNode(fragment, schema).eq(node)).toBe(
      true,
    );
  });

  // The binding deletes text it cannot build, for everyone.
  test.each([
    ["no event id", { eventRef: {} }],
    ["an event id that is not one", { eventRef: { eventId: 7 } }],
    ["true instead of attributes", { eventRef: true, aiGenerated: true }],
  ])("text with %s is kept", (_, attributes) => {
    const fragment = saved("Keep me", attributes);
    expect(shown(fragment)).toEqual([
      expect.objectContaining({ type: "text", text: "Keep me" }),
    ]);
    expect(fragment.length).toBe(1);
  });

  test("typing after a link or AI text does not extend it", () => {
    for (const name of ["eventRef", "aiGenerated"]) {
      expect(schema.marks[name]?.spec.inclusive).toBe(false);
    }
  });

  test("one piece of text links to one event", () => {
    const type = schema.marks.eventRef;
    if (!type) throw new Error("no eventRef mark");
    const first = type.create({ eventId });
    const second = type.create({ eventId: eventId.replace(/1$/, "2") });
    expect(second.addToSet(first.addToSet([]))).toEqual([second]);
  });
});

describe("the AI label", () => {
  const ai = (text: string) => ({
    type: "paragraph",
    content: [{ type: "text", text, marks: [{ type: "aiGenerated" }] }],
  });
  /** Two AI paragraphs, "First" at 1–6 and "Second" at 8–14, changed by `change`. */
  function edited(change: (tr: Transaction) => Transaction) {
    const state = EditorState.create({
      doc: schema.nodeFromJSON({
        type: "doc",
        content: [ai("First"), ai("Second")],
      }),
      plugins: [clearAiOnEdit()],
    });
    const next = state.applyTransaction(change(state.tr)).state.doc;
    const labels: string[] = [];
    next.forEach((node) => {
      const ai = hasAiText(schema.node("doc", null, [node]));
      labels.push(`${node.textContent}:${ai}`);
    });
    return labels;
  }

  test("goes from a paragraph whose text a person changed, and only from that one", () => {
    expect(edited((tr) => tr.insertText("!", 6))).toEqual([
      "First!:false",
      "Second:true",
    ]);
    expect(edited((tr) => tr.delete(8, 10))).toEqual([
      "First:true",
      "cond:false",
    ]);
  });

  test("stays when only a line is added, or a link set", () => {
    expect(edited((tr) => tr.split(6))).toEqual([
      "First:true",
      ":false",
      "Second:true",
    ]);
    const link = schema.marks.eventRef?.create({ eventId });
    if (!link) throw new Error("no eventRef mark");
    expect(edited((tr) => tr.addMark(1, 6, link))).toEqual([
      "First:true",
      "Second:true",
    ]);
  });

  test("stays when the change came from the shared document: the job, or someone else", () => {
    expect(
      edited((tr) =>
        tr.insertText("!", 6).setMeta(ySyncPluginKey, { isChangeOrigin: true }),
      ),
    ).toEqual(["First!:true", "Second:true"]);
  });
});

describe("links that Tab reaches", () => {
  test("one stop for each link, also when part of it is bold", () => {
    const link = (text: string, id = eventId, ...more: object[]) => ({
      type: "text",
      text,
      marks: [{ type: "eventRef", attrs: { eventId: id } }, ...more],
    });
    const doc = schema.nodeFromJSON({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "At " },
            link("14:03 "),
            link("UTC", eventId, { type: "bold" }),
            { type: "text", text: " and " },
            link("again"),
            link("another", "0198c0de-0000-7000-8000-000000000002"),
          ],
        },
      ],
    });
    const stops = linkStops(doc).find();
    expect(stops.map(({ from, to }) => doc.textBetween(from, to))).toEqual([
      "14:03 ",
      "again",
      "another",
    ]);
  });
});

describe("section states", () => {
  test("AI text is unchecked until its label is gone", () => {
    const text = (doc: Y.Doc, attributes: Record<string, unknown>) => {
      const paragraph = new Y.XmlElement("paragraph");
      const content = new Y.XmlText();
      content.insert(0, "Text", attributes);
      paragraph.insert(0, [content]);
      doc.getXmlFragment("summary").push([paragraph]);
      return content;
    };
    const doc = new Y.Doc();
    text(doc, { bold: {} });
    expect(sectionStates(doc).unchecked).toEqual([]);
    const written = text(doc, { aiGenerated: {} });
    expect(sectionStates(doc).unchecked).toEqual(["summary"]);
    written.format(0, 4, { aiGenerated: null });
    expect(sectionStates(doc).unchecked).toEqual([]);
  });

  test("the outline names what a section needs, the most urgent first", () => {
    const states = {
      empty: ["summary" as const, "impact" as const],
      drafting: ["impact" as const],
      replacing: [],
      unchecked: ["rootCauses" as const],
      failed: { summary: "unavailable" as const },
    };
    const kinds = (field: Parameters<typeof sectionNotes>[0], count = 0) =>
      sectionNotes(field, states, count).map(({ kind }) => kind);
    expect(kinds("summary", 2)).toEqual(["failed", "suggestions"]);
    expect(kinds("impact")).toEqual(["writing"]);
    expect(kinds("rootCauses")).toEqual(["unchecked"]);
    expect(kinds("wentWell")).toEqual([]);
    expect(sectionNotes("wentWell", states, 1)[0]?.text).toBe("1 suggestion");
  });

  test("which sections are empty, and which are being written; an old draft is over", () => {
    const doc = new Y.Doc();
    const paragraph = new Y.XmlElement("paragraph");
    paragraph.insert(0, [new Y.XmlText("Ours")]);
    doc.getXmlFragment("summary").push([paragraph]);
    doc.getXmlFragment("impact").push([new Y.XmlElement("paragraph")]);
    doc.getMap("drafts").set("impact", { startedAt: 1_000_000 });
    doc.getMap("drafts").set("wentWell", "nonsense");
    const states = sectionStates(doc, 1_010_000);
    expect(states.empty).toHaveLength(6);
    expect(states.empty).not.toContain("summary");
    expect(states.drafting).toEqual(["impact"]);
    expect(sectionStates(doc, 1_000_000 + 10 * 60_000).drafting).toEqual([]);
  });
});
