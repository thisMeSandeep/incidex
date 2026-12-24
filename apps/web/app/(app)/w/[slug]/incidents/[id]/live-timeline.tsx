"use client";

// The incident's timeline, kept live (step 4.5; the live part is useLiveRows, shared with the
// solutions since 5.1). An agent's event shows up without a refresh. This page's own adds go
// through an outbox (4.7), so they are shown at once and sent when the connection allows.
import { byOccurredAt, type RowEvent } from "@incidex/shared";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { deleteTimelineEventAction } from "@/actions/timeline-events";
import { ActionForm } from "@/components/action-form";
import { useConfirm } from "@/components/confirm";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
        <p className="text-sm text-muted-foreground">
          Offline: others' new events appear when the connection is back. Events
          you add are kept here and sent then; edit and delete need a
          connection.
        </p>
      )}
      {problem && (
        <p
          role="alert"
          className="flex items-center gap-3 text-sm text-destructive-foreground"
        >
          {problem}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={live.refetch}
          >
            Try again
          </Button>
        </p>
      )}
      {events.length === 0 ? (
        <p className="text-sm text-muted-foreground">No events yet.</p>
      ) : (
        <ol className="divide-y divide-border rounded-lg border bg-card">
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
                  <Badge>{event.eventType}</Badge>
                  <Writers row={event} />
                  {canEdit && (
                    <ActionForm
                      action={deleteTimelineEventAction}
                      hidden={{ slug, timelineEventId: event.id }}
                      label="Delete"
                      variant="danger"
                      confirm={{
                        title: "Delete this event?",
                        description: "This cannot be undone.",
                      }}
                      className="ml-auto flex flex-col gap-2"
                    />
                  )}
                </div>
                {/* Plain text: whatever a person or agent wrote is shown, never run as HTML. */}
                <p className="whitespace-pre-wrap break-words">{event.body}</p>
                {canEdit && (
                  <details>
                    <summary className="cursor-pointer text-muted-foreground">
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
  const { dialog, ask } = useConfirm();
  return (
    <li className="flex flex-col gap-1 bg-secondary p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">
          <LocalTime value={event.occurredAt} />
        </span>
        <Badge>{event.eventType}</Badge>
        <span className="text-muted-foreground" role="status">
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
          <p role="alert" className="text-destructive-foreground">
            {event.problem}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={async () => {
              const yes = await ask({
                title: "Discard this event?",
                description: "It was never saved.",
                action: "Discard",
              });
              if (yes) onDiscard();
            }}
          >
            Discard
          </Button>
        </div>
      )}
      {dialog}
    </li>
  );
}
