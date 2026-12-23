"use client";

// The incident's timeline, kept live (step 4.5; the live part is useLiveRows, shared with the
// solutions since 5.1). An agent's event shows up without a refresh. This page's own adds go
// through an outbox (4.7), so they are shown at once and sent when the connection allows.
import { byOccurredAt, type RowEvent } from "@incidex/shared";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { deleteTimelineEventAction } from "@/actions/timeline-events";
import { ActionForm, buttonClasses } from "@/components/action-form";
import { LocalTime } from "@/components/local-time";
import { Writers } from "@/components/writers";
import { ExtractEvents } from "./extract-events";
import { type Pending, sendEvent, TimelineOutbox } from "./outbox";
import { AddTimelineEventForm, EditTimelineEventForm } from "./timeline-forms";
import { refetchProblem, useLiveRows } from "./use-live-rows";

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

const readEvents = (body: unknown) =>
  (body as { events: TimelineRow[] }).events;

export function LiveTimeline({
  slug,
  incidentId,
  initial,
  canEdit,
  canExtract,
}: {
  slug: string;
  incidentId: string;
  /** The server's list as it rendered the page. */
  initial: TimelineRow[];
  canEdit: boolean;
  /** Whether the server has a chat model to read events from pasted text (step 6.2). */
  canExtract: boolean;
}) {
  const incidentUrl = `/api/w/${encodeURIComponent(slug)}/incidents/${encodeURIComponent(incidentId)}`;
  const url = `${incidentUrl}/timeline`;
  const live = useLiveRows({
    entity: "timelineEvent",
    incidentId,
    url,
    read: readEvents,
    initial,
    order: byOccurredAt,
  });
  const { apply, listening } = live;

  // This page's own adds (step 4.7): shown at once, sent now or when the connection is back.
  // Created once; `apply` is read through a ref so a new one is used without a new outbox.
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const [outbox] = useState(
    () =>
      new TimelineOutbox(
        (event) => sendEvent(url, event),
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

  // The realtime server is reachable again, so probably the web app too.
  useEffect(() => {
    if (listening) outbox.wake();
  }, [listening, outbox]);

  const saved = live.rows;
  const problem = refetchProblem(live.error, "the timeline");
  // The list as shown: saved rows, and this page's unsent ones not among them yet.
  const savedIds = new Set(saved.map((row) => row.id));
  const events: Shown[] = [
    ...saved,
    ...pending.filter((item) => !savedIds.has(item.id)),
  ].sort(byOccurredAt);

  return (
    <div className="flex flex-col gap-3">
      {!listening && !live.refused && (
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
            onClick={live.refetch}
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
      {canEdit && canExtract && (
        <ExtractEvents
          url={`${incidentUrl}/extract`}
          incidentId={incidentId}
          onAccept={(event) => outbox.add(event)}
        />
      )}
    </div>
  );
}

type Shown = TimelineRow | Pending;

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
