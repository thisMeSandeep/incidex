"use client";

// The incident's timeline, kept live (step 4.5; the live part is useLiveRows, shared with the
// solutions since 5.1). An agent's event shows up without a refresh. This page's own adds go
// through an outbox (4.7), so they are shown at once and sent when the connection allows.
import { byOccurredAt, type RowEvent } from "@incidex/shared";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  deleteTimelineEventAction,
  updateTimelineEventAction,
} from "@/actions/timeline-events";
import { ActionForm } from "@/components/action-form";
import { useConfirm } from "@/components/confirm";
import { LocalTime } from "@/components/local-time";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Writers } from "@/components/writers";
import { useArrivals } from "@/lib/use-arrivals";
import { EditForm, useEditing } from "./edit-form";
import { ExtractEvents } from "./extract-events";
import { ListProblem } from "./live-incident";
import { type Pending, sendEvent, TimelineOutbox } from "./outbox";
import { useTabMark } from "./panels";
import { AddTimelineEventForm, Fields } from "./timeline-forms";
import { useLiveRows } from "./use-live-rows";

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
  // On a phone the timeline can be behind another tab.
  useTabMark(
    "timeline",
    pending.some((item) => item.state === "failed")
      ? ", an event was not saved"
      : pending.some((item) => item.state === "waiting")
        ? ", an event is not sent yet"
        : undefined,
  );
  const list = useRef<HTMLOListElement>(null);
  useArrivals(list, saved);
  // The list as shown: saved rows, and this page's unsent ones not among them yet.
  const savedIds = new Set(saved.map((row) => row.id));
  const events: Shown[] = [
    ...saved,
    ...pending.filter((item) => !savedIds.has(item.id)),
  ].sort(byOccurredAt);

  return (
    <div className="flex flex-col gap-3 px-4 pb-4">
      {!listening && !live.refused && (
        <p className="text-sm text-muted-foreground">
          Offline: others' new events appear when the connection is back. Events
          you add are kept here and sent then; edit and delete need a
          connection.
        </p>
      )}
      <ListProblem live={live} what="the timeline" />
      {events.length === 0 ? (
        <p className="text-sm text-muted-foreground">No events yet.</p>
      ) : (
        <ol ref={list} className="-mx-4 divide-y divide-border border-y">
          {events.map((event) =>
            "state" in event ? (
              <PendingEvent
                key={event.id}
                event={event}
                onRetry={() => outbox.retry(event.id)}
                onDiscard={() => outbox.discard(event.id)}
              />
            ) : (
              <SavedEvent
                key={event.id}
                slug={slug}
                event={event}
                canEdit={canEdit}
              />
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

function SavedEvent({
  slug,
  event,
  canEdit,
}: {
  slug: string;
  event: TimelineRow;
  canEdit: boolean;
}) {
  const { editing, button, open, close } = useEditing();
  return (
    <li
      data-row={event.id}
      className="flex flex-col items-start gap-1 px-4 py-3 text-sm"
    >
      <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1">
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
      <p className="whitespace-pre-wrap wrap-anywhere">{event.body}</p>
      {editing ? (
        <div className="w-full pt-2">
          <EditForm
            action={updateTimelineEventAction}
            hidden={{ slug, timelineEventId: event.id }}
            values={{
              occurredAt: event.occurredAt,
              eventType: event.eventType,
              body: event.body,
            }}
            names={{
              occurredAt: "the time",
              eventType: "the type",
              body: "the text",
            }}
            changedBy={event.updatedByName}
            onClose={close}
          >
            {(state, loaded) => <Fields state={state} defaults={loaded} />}
          </EditForm>
        </div>
      ) : (
        canEdit && (
          <Button
            ref={button}
            variant="ghost"
            size="sm"
            className="-ml-3"
            onClick={open}
          >
            Edit
          </Button>
        )
      )}
    </li>
  );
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
  const { dialog, ask } = useConfirm();
  return (
    <li className="flex flex-col gap-1 bg-secondary px-4 py-3 text-sm">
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
