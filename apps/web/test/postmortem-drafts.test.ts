// What the postmortem page reads from the shared document about AI drafts, and how an accepted
// suggestion becomes editor content (step 6.5).
import { POSTMORTEM_DRAFTS } from "@incidex/shared";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { describe, expect, test } from "vitest";
import * as Y from "yjs";
import { sectionStates } from "../app/(app)/w/[slug]/incidents/[id]/postmortem/section-states";
import { suggestionContent } from "../app/(app)/w/[slug]/incidents/[id]/postmortem/suggestion-content";
import {
  ADDS_AI_TEXT,
  AiGenerated,
  clearAiOnEdit,
  EventRef,
  hasAiText,
  onlyAiText,
} from "../app/(app)/w/[slug]/incidents/[id]/postmortem-marks";

const schema = getSchema([StarterKit, EventRef, AiGenerated]);
const eventId = "019aa000-0000-7000-8000-000000000001";
const times = new Map([[eventId, "2026-12-01T14:03:00.000Z"]]);

describe("sectionStates", () => {
  const states = (draft: unknown, text = "") => {
    const doc = new Y.Doc();
    if (text) {
      const paragraph = new Y.XmlElement("paragraph");
      paragraph.insert(0, [new Y.XmlText(text)]);
      doc.getXmlFragment("summary").push([paragraph]);
    }
    doc.getMap(POSTMORTEM_DRAFTS).set("summary", draft);
    return sectionStates(doc, 1_000_000);
  };

  test("a failure shows until someone writes in the empty section", () => {
    const failed = { failed: "unavailable", replaces: false };
    expect(states(failed).failed).toEqual({ summary: "unavailable" });
    expect(states(failed).drafting).toEqual([]);
    expect(states(failed, "Ours").failed).toEqual({});
  });

  test("a failed replacement shows beside the text that stayed", () => {
    const failed = { failed: "misconfigured", replaces: true };
    expect(states(failed, "Ours").failed).toEqual({ summary: "misconfigured" });
  });

  test("a replacement is told apart from a new text; an old one is over", () => {
    const now = { startedAt: 999_000, replaces: true };
    expect(states(now, "Ours")).toMatchObject({
      drafting: ["summary"],
      replacing: ["summary"],
      failed: {},
    });
    expect(states({ ...now, replaces: false }).replacing).toEqual([]);
    expect(states({ ...now, startedAt: 0 }).drafting).toEqual([]);
  });

  test.each([null, "x", 7, {}, { failed: 7 }])("reads junk: %j", (junk) => {
    expect(states(junk).drafting).toEqual([]);
  });
});

describe("an accepted suggestion", () => {
  const document = (text: string) =>
    schema.nodeFromJSON({
      type: "doc",
      content: suggestionContent(text, times),
    });

  test("becomes paragraphs, one list and links, all labelled as AI's", () => {
    const doc = document(`Rolled back [[evt:${eventId}]].\n- One\n- Two`);
    doc.check();
    expect(doc.childCount).toBe(2);
    expect(doc.child(0).textContent).toBe("Rolled back (14:03 UTC).");
    expect(doc.child(1).type.name).toBe("bulletList");
    expect(doc.child(1).childCount).toBe(2);
    expect(onlyAiText(doc)).toBe(true);
    const link = doc.child(0).child(1);
    expect(link.marks.map((mark) => mark.type.name).sort()).toEqual([
      "aiGenerated",
      "eventRef",
    ]);
  });

  test("HTML stays text, and a link to a deleted event is left out", () => {
    const gone = eventId.replace(/1$/, "2");
    const doc = document(`<img src=x onerror=alert(1)> [[evt:${gone}]].`);
    expect(doc.child(0).textContent).toBe("<img src=x onerror=alert(1)>.");
    expect(suggestionContent(`[[evt:${gone}]]`, times)).toEqual([]);
  });

  test("keeps its label when it is added, unlike what a person types", () => {
    const state = EditorState.create({ schema, plugins: [clearAiOnEdit()] });
    const nodes = document("Proposed.").content;
    const add = (meta: boolean) => {
      const tr = state.tr.replaceWith(0, state.doc.content.size, nodes);
      if (meta) tr.setMeta(ADDS_AI_TEXT, true);
      return hasAiText(state.applyTransaction(tr).state.doc);
    };
    expect(add(true)).toBe(true);
    expect(add(false)).toBe(false);
  });
});

test("onlyAiText: one word of a person's is enough to ask before replacing", () => {
  const ai = { type: "text", text: "AI", marks: [{ type: "aiGenerated" }] };
  const doc = (...content: object[]) =>
    schema.nodeFromJSON({
      type: "doc",
      content: [{ type: "paragraph", content }],
    });
  expect(onlyAiText(doc(ai))).toBe(true);
  expect(onlyAiText(doc(ai, { type: "text", text: " ours" }))).toBe(false);
});
