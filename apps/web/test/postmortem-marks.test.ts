// The postmortem's marks as they are saved: attributes in the Yjs document (step 6.3). The
// postmortem job (6.4) writes these attributes itself, so their names and shapes are checked.
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import {
  prosemirrorToYXmlFragment,
  yXmlFragmentToProseMirrorRootNode,
} from "@tiptap/y-tiptap";
import { describe, expect, test } from "vitest";
import * as Y from "yjs";
import {
  AiGenerated,
  EventRef,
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
