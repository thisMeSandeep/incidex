// Turns the model's streamed text into pieces for the document (step 6.4): blocks, text and
// links to events. The text arrives cut anywhere, also in the middle of a marker, so the end of
// what has arrived is held back while it could still become something else.
import { unescapeIncidentText } from "@incidex/ai";

export type DraftPiece =
  | { type: "block"; block: "paragraph" | "bullet" }
  | { type: "text"; text: string }
  /** `text` is what the link shows. */
  | { type: "event"; eventId: string; text: string };

export interface LinkableEvent {
  id: string;
  occurredAt: Date;
}

/**
 * What may not be used yet at the end of the text: spaces (they go if a line ends or a marker
 * follows), a dash that may start a bullet, an unfinished marker, an unfinished "&lt;". A "[["
 * that goes on too long is not a marker.
 */
const UNFINISHED = /\s*(?:\[(?:\[[^\]\n]{0,60}\]?)?|&\w{0,4}|[-*•])?\s*$/;
const MARKER = /\s*\[\[evt:([^\]\n]*)\]\]/g;

export class DraftText {
  private pending = "";
  private atLineStart = true;

  /** The incident's events by the number the model knows them by. */
  constructor(private readonly events: Map<number, LinkableEvent>) {}

  push(delta: string): DraftPiece[] {
    this.pending += delta.replaceAll("\0", "").replaceAll("\r", "");
    const cut = UNFINISHED.exec(this.pending)?.index ?? this.pending.length;
    return this.take(cut);
  }

  /** The held-back rest, once the model is done. */
  end(): DraftPiece[] {
    return this.take(this.pending.trimEnd().length);
  }

  private take(length: number): DraftPiece[] {
    const ready = this.pending.slice(0, length);
    this.pending = this.pending.slice(length);
    const pieces: DraftPiece[] = [];
    ready.split("\n").forEach((part, i, lines) => {
      if (i > 0) this.atLineStart = true;
      let line = i < lines.length - 1 ? part.trimEnd() : part;
      if (this.atLineStart) {
        line = line.trimStart();
        if (!line) return;
        const bullet = /^[-*•]\s+/.exec(line);
        if (bullet) line = line.slice(bullet[0].length);
        this.atLineStart = false;
        pieces.push({ type: "block", block: bullet ? "bullet" : "paragraph" });
      }
      this.inline(line, pieces);
    });
    return pieces;
  }

  private inline(line: string, pieces: DraftPiece[]) {
    const text = (value: string) => {
      if (value)
        pieces.push({ type: "text", text: unescapeIncidentText(value) });
    };
    let from = 0;
    for (const marker of line.matchAll(MARKER)) {
      text(line.slice(from, marker.index));
      from = marker.index + marker[0].length;
      for (const [number] of (marker[1] ?? "").matchAll(/\d+/g)) {
        const event = this.events.get(Number(number));
        // Not an event of this incident: the marker is dropped, the statement stays.
        if (!event) continue;
        text(" (");
        pieces.push({
          type: "event",
          eventId: event.id,
          text: `${event.occurredAt.toISOString().slice(11, 16)} UTC`,
        });
        text(")");
      }
    }
    text(line.slice(from));
  }
}
