// The postmortem's two marks (step 6.3). In the Yjs document a mark is an attribute on the text,
// under the mark's name: `eventRef: { eventId }` and `aiGenerated: {}`. The draft job (6.4)
// writes those attributes itself, so the names and shapes are part of the saved documents.
//
// Both tolerate anything: text whose marks the editor cannot build is not skipped by the Yjs
// binding but DELETED from the document, for everyone. So a missing or odd eventId is a link
// that leads nowhere, never an error.
import { AI_GENERATED_MARK, EVENT_REF_MARK } from "@incidex/shared";
import { Mark, mergeAttributes } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { ySyncPluginKey } from "@tiptap/y-tiptap";

export const EVENT_REF = EVENT_REF_MARK;
export const AI_GENERATED = AI_GENERATED_MARK;
/** On the rendered link: the event's id. Text, never a URL, so it can only be looked up. */
export const EVENT_REF_ATTRIBUTE = "data-event-ref";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * What makes links reachable with Tab where the text is read-only, and has no caret to put in
 * them. Decorations, so nothing of it is saved. The first text of a link gets them: a link that is
 * partly bold is several texts, and still one stop.
 */
export function linkStops(doc: Node): DecorationSet {
  const stops: Decoration[] = [];
  doc.descendants((block, at) => {
    if (!block.isTextblock) return true;
    const links: { id: unknown; label: string; from: number; to: number }[] =
      [];
    let from = at + 1;
    let inLink = false;
    for (const node of block.children) {
      const id = node.marks.find(({ type }) => type.name === EVENT_REF)?.attrs
        .eventId;
      const last = links.at(-1);
      if (id === undefined) inLink = false;
      else if (inLink && last && last.id === id) last.label += node.textContent;
      else {
        links.push({
          id,
          label: node.textContent,
          from,
          to: from + node.nodeSize,
        });
        inLink = true;
      }
      from += node.nodeSize;
    }
    for (const { label, from, to } of links) {
      stops.push(
        Decoration.inline(from, to, {
          tabindex: "0",
          role: "button",
          "aria-label": `${label}, linked timeline event`,
        }),
      );
    }
    return false;
  });
  return DecorationSet.create(doc, stops);
}

/** Links text to a timeline event of the same incident, by id: it shows the event as it is now. */
export const EventRef = Mark.create<{ onOpen: (eventId: string) => void }>({
  name: EVENT_REF,
  // Before the starter kit's Mod-Enter (a line break), which still works outside a link.
  priority: 1000,
  // Typing right after a link is not part of it.
  inclusive: false,
  addOptions() {
    return { onOpen: () => {} };
  },
  addAttributes() {
    return {
      eventId: {
        default: null,
        parseHTML: (element) => element.getAttribute(EVENT_REF_ATTRIBUTE),
        renderHTML: ({ eventId }) => ({ [EVENT_REF_ATTRIBUTE]: eventId }),
      },
    };
  },
  parseHTML() {
    return [
      {
        tag: `span[${EVENT_REF_ATTRIBUTE}]`,
        getAttrs: (element) =>
          UUID.test(element.getAttribute(EVENT_REF_ATTRIBUTE) ?? "")
            ? null
            : false,
      },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        class: "event-ref",
        title: "Linked timeline event (click, or Ctrl/⌘ + Enter, to see it)",
      }),
      0,
    ];
  },
  addKeyboardShortcuts() {
    return {
      // The way in without a mouse, with the caret in the link.
      "Mod-Enter": () => {
        const { eventId } = this.editor.getAttributes(EVENT_REF);
        if (!eventId) return false;
        this.options.onOpen(String(eventId));
        return true;
      },
    };
  },
  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin({
        props: {
          // The option, not `isEditable`: that one needs the view, which is still being made.
          decorations: ({ doc }) =>
            editor.options.editable ? null : linkStops(doc),
        },
      }),
    ];
  },
});

/** On a transaction that adds AI text: it keeps its label (step 6.5, accepted suggestions). */
export const ADDS_AI_TEXT = "addsAiText";

/** Whether all text is AI's and unchecked, so replacing it loses nothing a person wrote. */
export function onlyAiText(doc: Node): boolean {
  let only = true;
  doc.descendants((node) => {
    if (node.isLeaf && !node.marks.some((m) => m.type.name === AI_GENERATED)) {
      only = false;
    }
    return only;
  });
  return only;
}

/** The paragraphs that hold AI-written text, with their positions. */
function aiBlocks(doc: Node): { node: Node; pos: number }[] {
  const blocks: { node: Node; pos: number }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const type = node.type.schema.marks[AI_GENERATED];
    if (type && node.rangeHasMark(0, node.content.size, type)) {
      blocks.push({ node, pos });
    }
    return false;
  });
  return blocks;
}

export const hasAiText = (doc: Node) => aiBlocks(doc).length > 0;

/**
 * A paragraph whose text this person changed is theirs: its AI label goes (step 6.4). The whole
 * paragraph, since whoever edits one has read it. Compared by text, so a new line after it, a
 * link on it or a move keeps the label. Other people's changes, and undo, arrive through the
 * Yjs binding, with the label already as it should be.
 */
export const clearAiOnEdit = () =>
  new Plugin({
    appendTransaction(transactions, before, after) {
      if (!transactions.some((tr) => tr.docChanged)) return null;
      if (
        transactions.some(
          (tr) => tr.getMeta(ySyncPluginKey) || tr.getMeta(ADDS_AI_TEXT),
        )
      ) {
        return null;
      }
      const type = after.schema.marks[AI_GENERATED];
      const blocks = aiBlocks(after.doc);
      if (!type || blocks.length === 0) return null;
      const unchanged = new Set(
        aiBlocks(before.doc).map(({ node }) => node.textContent),
      );
      const tr = after.tr;
      for (const { node, pos } of blocks) {
        if (unchanged.has(node.textContent)) continue;
        tr.removeMark(pos + 1, pos + 1 + node.content.size, type);
      }
      if (!tr.docChanged) return null;
      // Typing on in bold must stay bold.
      if (after.storedMarks) tr.setStoredMarks(after.storedMarks);
      return tr;
    },
  });

/** Text an AI model wrote that no person has edited or checked yet. The draft job writes it. */
export const AiGenerated = Mark.create({
  name: AI_GENERATED,
  // What a person types after it is theirs.
  inclusive: false,
  parseHTML() {
    return [{ tag: "span[data-ai-generated]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-ai-generated": "",
        class: "ai-generated",
        title: "Written by AI, not checked yet",
      }),
      0,
    ];
  },
  addProseMirrorPlugins() {
    return [clearAiOnEdit()];
  },
});
