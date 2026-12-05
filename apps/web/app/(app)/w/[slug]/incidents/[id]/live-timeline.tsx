"use client";

// The incident's timeline, kept live (step 4.5). The server renders it once; after that, rows
// arrive as stateless messages on the page's realtime connection (an agent's event shows up
// without a refresh), and go into TanStack Query's cache.
//
// Messages are a hint, Postgres is the truth: a message can be lost (the connection dropped,
// Redis was down, the server restarted), so the list is fetched again whenever that may have
// happened: once connected (and after every reconnect), on focus, and on "resync".
import {
  applyRowEvent,
  byOccurredAt,
  parseLiveMessage,
  RESYNC,
  type RowEvent,
} from "@incidex/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import { deleteTimelineEventAction } from "@/actions/timeline-events";
import { ActionForm, buttonClasses } from "@/components/action-form";
import { LocalTime } from "@/components/local-time";
import { Writers } from "@/components/writers";
import { useLive } from "./live-connection";
import { EditTimelineEventForm } from "./timeline-forms";

/** A timeline row as JSON carries it: dates as ISO strings. */
export interface TimelineRow {
  id: string;
  incidentId: string;
  occurredAt: string;
  eventType: string;
  body: string;
  createdByName: string;
  createdByType: "human" | "agent";
  updatedByName: string | null;
  updatedByType: "human" | "agent" | null;
  createdAt: string;
  updatedAt: string;
}

/** Why the last refetch failed, when it is not worth retrying by itself. */
class RefetchFailed extends Error {
  constructor(readonly status: number) {
    super(`timeline refetch: ${status}`);
  }
}

export function LiveTimeline({
  slug,
  incidentId,
  initial,
  canEdit,
}: {
  slug: string;
  incidentId: string;
  /** The server's list as it rendered the page. */
  initial: TimelineRow[];
  canEdit: boolean;
}) {
  const queryClient = useQueryClient();
  const { provider, state } = useLive();
  const queryKey = useMemo(() => ["timeline", incidentId], [incidentId]);

  // Ids deleted while this page is open: a late upsert must not bring one back.
  const deleted = useRef(new Set<string>()).current;
  // Events that arrive while a refetch is under way: its answer may be older than they are,
  // so they are applied again on top of it.
  const inFlight = useRef(new Set<RowEvent[]>()).current;

  const timeline = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const arrived: RowEvent[] = [];
      inFlight.add(arrived);
      try {
        const response = await fetch(
          `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incidentId)}/timeline`,
          { signal, cache: "no-store" },
        );
        if (!response.ok) throw new RefetchFailed(response.status);
        let rows = ((await response.json()) as { events: TimelineRow[] })
          .events;
        for (const event of arrived) {
          rows = applyRowEvent(rows, event, deleted, byOccurredAt);
        }
        return rows;
      } finally {
        inFlight.delete(arrived);
      }
    },
    initialData: initial,
    // The server just rendered it; the first refetch comes once the connection is up.
    refetchOnMount: false,
    // Signed out or no longer allowed: asking again will not help.
    retry: (count, error) =>
      !(error instanceof RefetchFailed && error.status < 500) && count < 3,
  });

  // Rows from the realtime server.
  useEffect(() => {
    if (!provider) return;
    const onStateless = ({ payload }: { payload: string }) => {
      const message = parseLiveMessage(payload);
      if (!message) return;
      if (message === RESYNC) {
        void queryClient.invalidateQueries({ queryKey });
        return;
      }
      // The agents here (4.6) are the presence list's.
      if (!("op" in message)) return;
      if (
        message.entity !== "timelineEvent" ||
        message.incidentId !== incidentId
      ) {
        return;
      }
      for (const arrived of inFlight) arrived.push(message);
      queryClient.setQueryData<TimelineRow[]>(queryKey, (rows) =>
        rows ? applyRowEvent(rows, message, deleted, byOccurredAt) : rows,
      );
    };
    provider.on("stateless", onStateless);
    return () => {
      provider.off("stateless", onStateless);
    };
  }, [provider, queryClient, queryKey, incidentId, inFlight, deleted]);

  // Connected (first time or again): anything published before that was not received. This
  // also covers the gap between the server rendering the page and the connection opening.
  const listening = state.synced && state.connection === "connected";
  useEffect(() => {
    if (listening) void queryClient.invalidateQueries({ queryKey });
  }, [listening, queryClient, queryKey]);

  // The server rendered the page again (this person's own add, edit or delete calls
  // refresh()): fetch, rather than trust a list that may be older than the cache.
  const firstInitial = useRef(initial);
  useEffect(() => {
    if (initial !== firstInitial.current) {
      void queryClient.invalidateQueries({ queryKey });
    }
  }, [initial, queryClient, queryKey]);

  const events = timeline.data;
  const problem = refetchProblem(timeline.error);

  return (
    <div className="flex flex-col gap-3">
      {!listening && state.refused === undefined && (
        <p className="text-sm text-zinc-500">
          Offline: new events appear when the connection is back.
        </p>
      )}
      {problem && (
        <p
          role="alert"
          className="flex items-center gap-3 text-sm text-red-600"
        >
          {problem}
          <button
            type="button"
            className={buttonClasses.secondary}
            onClick={() => void timeline.refetch()}
          >
            Try again
          </button>
        </p>
      )}
      {events.length === 0 ? (
        <p className="text-sm text-zinc-500">No events yet.</p>
      ) : (
        <ol className="divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {events.map((event) => (
            <li key={event.id} className="flex flex-col gap-1 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">
                  <LocalTime value={event.occurredAt} />
                </span>
                <span className="rounded bg-zinc-100 px-1.5 text-xs dark:bg-zinc-800">
                  {event.eventType}
                </span>
                <Writers row={event} />
                {canEdit && (
                  <ActionForm
                    action={deleteTimelineEventAction}
                    hidden={{ slug, timelineEventId: event.id }}
                    label="Delete"
                    variant="danger"
                    confirm="Delete this event? This cannot be undone."
                    className="ml-auto flex flex-col gap-2"
                  />
                )}
              </div>
              {/* Plain text: whatever a person or agent wrote is shown, never run as HTML. */}
              <p className="whitespace-pre-wrap break-words">{event.body}</p>
              {canEdit && (
                <details>
                  <summary className="cursor-pointer text-zinc-500">
                    Edit
                  </summary>
                  {/* Remounts when the event changes, so the form shows the saved values. */}
                  <EditTimelineEventForm
                    key={event.updatedAt}
                    slug={slug}
                    event={event}
                  />
                </details>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function refetchProblem(error: Error | null): string | undefined {
  if (!error) return undefined;
  if (error instanceof RefetchFailed && error.status === 401) {
    return "You are signed out, so the timeline no longer updates. Sign in again to see new events.";
  }
  if (error instanceof RefetchFailed && error.status === 404) {
    return "This incident cannot be loaded: it may have been deleted, or you may no longer be a member.";
  }
  return "Could not refresh the timeline; it may be out of date.";
}
