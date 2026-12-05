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
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { deleteTimelineEventAction } from "@/actions/timeline-events";
import { ActionForm, buttonClasses } from "@/components/action-form";
import { LocalTime } from "@/components/local-time";
import { Writers } from "@/components/writers";
import { useLive } from "./live-connection";
import { type Pending, sendEvent, TimelineOutbox } from "./outbox";
import { AddTimelineEventForm, EditTimelineEventForm } from "./timeline-forms";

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

  /** One change into the cache, also for a refetch under way (see inFlight). */
  const apply = useCallback(
    (event: RowEvent) => {
      for (const arrived of inFlight) arrived.push(event);
      queryClient.setQueryData<TimelineRow[]>(queryKey, (rows) =>
        rows ? applyRowEvent(rows, event, deleted, byOccurredAt) : rows,
      );
    },
    [queryClient, queryKey, inFlight, deleted],
  );

  // This page's own adds (step 4.7): shown at once, sent now or when the connection is back.
  // Created once; `apply` is read through a ref so a new one is used without a new outbox.
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const [outbox] = useState(
    () =>
      new TimelineOutbox(
        (event) =>
          sendEvent(
            `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incidentId)}/timeline`,
            event,
          ),
        // The saved row has the outbox entry's id, so it takes its place, and the copy that
        // arrives from the realtime server later changes nothing.
        (row) => applyRef.current({ op: "upsert", row } as RowEvent),
      ),
  );
  const pending = useSyncExternalStore(
    outbox.subscribe,
    outbox.snapshot,
    outbox.snapshot,
  );
  useEffect(() => {
    outbox.start();
    // Back online: send now rather than at the next timed attempt.
    const wake = () => outbox.wake();
    window.addEventListener("online", wake);
    // Unsent events exist nowhere else: leaving would lose them.
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (outbox.unsent) event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("online", wake);
      window.removeEventListener("beforeunload", onBeforeUnload);
      outbox.stop();
    };
  }, [outbox]);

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
      apply(message);
    };
    provider.on("stateless", onStateless);
    return () => {
      provider.off("stateless", onStateless);
    };
  }, [provider, queryClient, queryKey, incidentId, apply]);

  // Connected (first time or again): anything published before that was not received. This
  // also covers the gap between the server rendering the page and the connection opening.
  const listening = state.synced && state.connection === "connected";
  // The browser knows at once when the network is gone; a socket can take a while to notice.
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  useEffect(() => {
    if (!listening) return;
    void queryClient.invalidateQueries({ queryKey });
    // The realtime server is reachable again, so probably the web app too.
    outbox.wake();
  }, [listening, queryClient, queryKey, outbox]);

  // The server rendered the page again (this person's own add, edit or delete calls
  // refresh()): fetch, rather than trust a list that may be older than the cache.
  const firstInitial = useRef(initial);
  useEffect(() => {
    if (initial !== firstInitial.current) {
      void queryClient.invalidateQueries({ queryKey });
    }
  }, [initial, queryClient, queryKey]);

  const saved = timeline.data;
  const problem = refetchProblem(timeline.error);
  // The list as shown: saved rows, and this page's unsent ones not among them yet.
  const savedIds = new Set(saved.map((row) => row.id));
  const events: Shown[] = [
    ...saved,
    ...pending.filter((item) => !savedIds.has(item.id)),
  ].sort(byOccurredAt);

  return (
    <div className="flex flex-col gap-3">
      {(!online || !listening) && state.refused === undefined && (
        <p className="text-sm text-zinc-500">
          Offline: others' new events appear when the connection is back. Events
          you add are kept here and sent then; edit and delete need a
          connection.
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
          {events.map((event) =>
            "state" in event ? (
              <PendingEvent
                key={event.id}
                event={event}
                onRetry={() => outbox.retry(event.id)}
                onDiscard={() => outbox.discard(event.id)}
              />
            ) : (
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
            ),
          )}
        </ol>
      )}
      {canEdit && (
        <AddTimelineEventForm
          incidentId={incidentId}
          onAdd={(event) => outbox.add(event)}
        />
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

type Shown = TimelineRow | Pending;

function subscribeOnline(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** An event this page added that the server has not confirmed yet. */
function PendingEvent({
  event,
  onRetry,
  onDiscard,
}: {
  event: Pending;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  return (
    <li className="flex flex-col gap-1 bg-zinc-50 p-3 text-sm dark:bg-zinc-900">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">
          <LocalTime value={event.occurredAt} />
        </span>
        <span className="rounded bg-zinc-100 px-1.5 text-xs dark:bg-zinc-800">
          {event.eventType}
        </span>
        <span className="text-zinc-500" role="status">
          {event.state === "sending"
            ? "Sending…"
            : event.state === "waiting"
              ? "Not sent yet: it is sent when the connection is back."
              : "Not saved."}
        </span>
      </div>
      <p className="whitespace-pre-wrap break-words">{event.body}</p>
      {event.state === "failed" && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-red-600">
            {event.problem}
          </p>
          <button
            type="button"
            className={buttonClasses.secondary}
            onClick={onRetry}
          >
            Try again
          </button>
          <button
            type="button"
            className={buttonClasses.danger}
            onClick={() => {
              if (window.confirm("Discard this event? It was never saved.")) {
                onDiscard();
              }
            }}
          >
            Discard
          </button>
        </div>
      )}
    </li>
  );
}
