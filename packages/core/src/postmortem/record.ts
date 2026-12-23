// The incident as text for the model (step 6.4), and which event each number means. Numbers
// instead of ids: shorter to write, and easier for a model to copy without a mistake.
import type { listActionItems } from "../action-items/data";
import type { listFindings } from "../findings/data";
import type { findIncident } from "../incidents/data";
import type { listTimelineEvents } from "../timeline-events/data";
import type { LinkableEvent } from "./draft-text";

type Rows<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>;

export interface IncidentRecord {
  incident: NonNullable<Rows<typeof findIncident>>;
  events: Rows<typeof listTimelineEvents>;
  findings: Rows<typeof listFindings>;
  actionItems: Rows<typeof listActionItems>;
}

/** Of a very long timeline the beginning and the end are kept: how it started, how it ended. */
const FIRST_EVENTS = 600;
const LAST_EVENTS = 400;
/** All event texts together; each gets an equal share, between these two. */
const EVENTS_MAX = 100_000;
const EVENT_TEXT = { min: 100, max: 1_000 };
const OTHER_TEXT_MAX = 2_000;

/** One line, so no text can pretend to be another entry of the record. */
function oneLine(text: string, max: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

const time = (date: Date) =>
  `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** Who wrote a row, without names: a postmortem is about what happened, not about who. */
const writer = (row: { createdByType: "human" | "agent" }) =>
  row.createdByType === "agent" ? "AI agent" : "person";

export function incidentRecord({
  incident,
  events,
  findings,
  actionItems,
}: IncidentRecord): { text: string; events: Map<number, LinkableEvent> } {
  const share = Math.floor(EVENTS_MAX / Math.max(1, events.length));
  const max = Math.min(EVENT_TEXT.max, Math.max(EVENT_TEXT.min, share));
  const numbers = new Map<number, LinkableEvent>();
  const lines = events.flatMap((event, i) => {
    if (events.length > FIRST_EVENTS + LAST_EVENTS) {
      if (i === FIRST_EVENTS) {
        return `(${events.length - FIRST_EVENTS - LAST_EVENTS} events left out here)`;
      }
      if (i > FIRST_EVENTS && i < events.length - LAST_EVENTS) return [];
    }
    numbers.set(i + 1, { id: event.id, occurredAt: event.occurredAt });
    return `${i + 1}| ${time(event.occurredAt)} | ${event.eventType} | ${writer(event)} | ${oneLine(event.body, max)}`;
  });
  const list = (items: string[]) =>
    items.length > 0 ? items.join("\n") : "(none)";
  const text = [
    `Title: ${oneLine(incident.title, OTHER_TEXT_MAX)}`,
    `Severity: ${incident.severity}`,
    `Started: ${time(incident.startedAt)}`,
    `Resolved: ${incident.resolvedAt ? time(incident.resolvedAt) : "(not recorded)"}`,
    `Description: ${incident.description ? oneLine(incident.description, OTHER_TEXT_MAX) : "(none)"}`,
    `\nTimeline:\n${list(lines)}`,
    `\nFindings:\n${list(
      findings.map(
        (f) =>
          `- ${f.kind}, confidence ${f.confidence}, by ${writer(f)}: ${oneLine(f.statement, OTHER_TEXT_MAX)}${f.evidence ? ` Evidence: ${oneLine(f.evidence, OTHER_TEXT_MAX)}` : ""}`,
      ),
    )}`,
    `\nRecorded action items:\n${list(
      actionItems.map(
        (item) =>
          `- ${item.doneAt ? "done" : "open"}: ${oneLine(item.title, OTHER_TEXT_MAX)}`,
      ),
    )}`,
  ].join("\n");
  return { text, events: numbers };
}
