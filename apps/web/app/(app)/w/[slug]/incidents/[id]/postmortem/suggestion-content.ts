// An agent's suggestion as it is shown and as it goes into the editor (step 6.5). Its text is
// only ever text: nothing in it can become a link, a tag or formatting of its own choice.
import {
  AI_GENERATED_MARK,
  EVENT_REF_MARK,
  type SuggestionBlock,
  suggestionBlocks,
} from "@incidex/shared";
import type { JSONContent } from "@tiptap/core";

export interface SuggestionPart {
  text: string;
  /** Set on a link to this timeline event. */
  eventId?: string;
}

type EventTimes = ReadonlyMap<string, string>;

/** The parts of a block; a link shows the event's time, one to a deleted event is left out. */
export function suggestionParts(
  { pieces }: SuggestionBlock,
  occurredAt: EventTimes,
): SuggestionPart[] {
  const parts: SuggestionPart[] = [];
  for (const piece of pieces) {
    if (piece.type === "text") {
      parts.push({ text: piece.text });
      continue;
    }
    const time = occurredAt.get(piece.eventId);
    if (!time) continue;
    parts.push(
      { text: parts.length > 0 ? " (" : "(" },
      { text: `${time.slice(11, 16)} UTC`, eventId: piece.eventId },
      { text: ")" },
    );
  }
  return parts;
}

/** The suggestion as editor content, all of it labelled as AI text nobody checked. */
export function suggestionContent(
  text: string,
  occurredAt: EventTimes,
): JSONContent[] {
  const content: JSONContent[] = [];
  for (const block of suggestionBlocks(text)) {
    const parts = suggestionParts(block, occurredAt);
    // Only links to deleted events: nothing left to say.
    if (parts.length === 0) continue;
    const paragraph: JSONContent = {
      type: "paragraph",
      content: parts.map((part) => ({
        type: "text",
        text: part.text,
        marks: [
          { type: AI_GENERATED_MARK },
          ...(part.eventId
            ? [{ type: EVENT_REF_MARK, attrs: { eventId: part.eventId } }]
            : []),
        ],
      })),
    };
    if (block.type === "paragraph") {
      content.push(paragraph);
      continue;
    }
    const item: JSONContent = { type: "listItem", content: [paragraph] };
    const last = content.at(-1);
    if (last?.type === "bulletList") last.content?.push(item);
    else content.push({ type: "bulletList", content: [item] });
  }
  return content;
}
