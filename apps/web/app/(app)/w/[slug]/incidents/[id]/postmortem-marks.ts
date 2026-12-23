// The postmortem's two marks (step 6.3). In the Yjs document a mark is an attribute on the text,
// under the mark's name: `eventRef: { eventId }` and `aiGenerated: {}`. The postmortem job (6.4)
// writes those attributes itself, so the names and shapes are part of the saved documents.
//
// Both tolerate anything: text whose marks the editor cannot build is not skipped by the Yjs
// binding but DELETED from the document, for everyone. So a missing or odd eventId is a link
// that leads nowhere, never an error.
import { Mark, mergeAttributes } from "@tiptap/core";

export const EVENT_REF = "eventRef";
export const AI_GENERATED = "aiGenerated";
/** On the rendered link: the event's id. Text, never a URL, so it can only be looked up. */
export const EVENT_REF_ATTRIBUTE = "data-event-ref";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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
});

/** Text an AI model wrote that no person has checked yet. Step 6.4 writes and removes it. */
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
});
