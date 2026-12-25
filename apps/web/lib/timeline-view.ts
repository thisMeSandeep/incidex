// What of a timeline is shown (step U.6): its search, filters and order, and how they live in the
// URL. The page holds every event, so all of it happens in the browser.
import { TIMELINE_EVENT_TYPES, type TimelineEventType } from "@incidex/shared";
import { matches } from "./matches";

export const WRITERS = ["human", "agent"] as const;
export type Writer = (typeof WRITERS)[number];

export interface TimelineView {
  q: string;
  /** None chosen means any, here and for the types. */
  writers: Writer[];
  types: TimelineEventType[];
  oldestFirst: boolean;
}

export const EVERYTHING = { q: "", writers: [], types: [] };

/** Anyone can edit a URL: unknown values are dropped. */
export function readTimelineView(params: URLSearchParams): TimelineView {
  const writers = params.getAll("by");
  const types = params.getAll("type");
  return {
    q: (params.get("q") ?? "").slice(0, 200),
    writers: WRITERS.filter((writer) => writers.includes(writer)),
    types: TIMELINE_EVENT_TYPES.filter((type) => types.includes(type)),
    oldestFirst: params.get("order") === "asc",
  };
}

/** `search` with this view in it. What else it holds is kept. */
export function writeTimelineView(search: string, view: TimelineView): string {
  const params = new URLSearchParams(search);
  for (const name of ["q", "by", "type", "order"]) params.delete(name);
  const q = view.q.trim();
  if (q) params.set("q", q);
  for (const writer of view.writers) params.append("by", writer);
  for (const type of view.types) params.append("type", type);
  if (view.oldestFirst) params.set("order", "asc");
  return params.size > 0 ? `?${params}` : "";
}

export const isNarrowed = ({ q, writers, types }: TimelineView) =>
  q.trim() !== "" || writers.length > 0 || types.length > 0;

/** Every word must be somewhere in the text, the type or the names of who wrote it. */
export function inTimelineView(
  event: {
    eventType: string;
    body: string;
    createdByName: string;
    createdByType: Writer;
    updatedByName: string | null;
  },
  { q, writers, types }: TimelineView,
): boolean {
  if (writers.length > 0 && !writers.includes(event.createdByType)) {
    return false;
  }
  if (types.length > 0 && !types.some((type) => type === event.eventType)) {
    return false;
  }
  return matches(q, [
    event.body,
    event.eventType,
    event.createdByName,
    event.updatedByName,
  ]);
}
