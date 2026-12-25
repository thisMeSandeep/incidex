"use client";

// The incident's timeline, kept live (step 4.5; the live part is useLiveRows, shared with the
// solutions since 5.1). An agent's event shows up without a refresh. This page's own adds go
// through an outbox (4.7), so they are shown at once and sent when the connection allows.
import {
  byOccurredAt,
  type RowEvent,
  type TimelineEventType,
} from "@incidex/shared";
import { ClockIcon, TriangleAlertIcon } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  deleteTimelineEventAction,
  updateTimelineEventAction,
} from "@/actions/timeline-events";
import { Avatar } from "@/components/avatar";
import { Card, NoMatch, Nothing } from "@/components/card";
import { useConfirm } from "@/components/confirm";
import { EditForm, useRowEditing } from "@/components/edit-form";
import { Highlight } from "@/components/highlight";
import { LongText } from "@/components/long-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { eventTime } from "@/lib/day";
import { EVENT_TYPE_CONFIG } from "@/lib/incident-config";
import {
  EVERYTHING,
  inTimelineView,
  isNarrowed,
  type TimelineView,
} from "@/lib/timeline-view";
import { useArrivals } from "@/lib/use-arrivals";
import { useHydrated } from "@/lib/use-hydrated";
import { useNow } from "@/lib/use-now";
import { ExtractEvents, useExtraction } from "./extract-events";
import { ListProblem } from "./live-incident";
import {
  type NewEvent,
  type Pending,
  sendEvent,
  TimelineOutbox,
} from "./outbox";
import { useTabMark, useTabRows } from "./panels";
import { RowTools } from "./row-tools";
import { AddTimelineEvent, Fields } from "./timeline-forms";
import { TimelineToolbar, useTimelineView } from "./timeline-toolbar";
import { useLiveRows } from "./use-live-rows";
import { usePages, useStaying } from "./use-pages";

/** A timeline row as JSON carries it: dates as ISO strings. */
export interface TimelineRow {
  id: string;
  incidentId: string;
  occurredAt: string;
  eventType: TimelineEventType;
  body: string;
  createdById: string;
  createdByName: string;
  createdByType: "human" | "agent";
  updatedByName: string | null;
  updatedByType: "human" | "agent" | null;
  createdAt: string;
  updatedAt: string;
}

const readEvents = (body: unknown) =>
  (body as { events: TimelineRow[] }).events;
const HEADING = "timeline-heading";
/** With this many events there is something to search. */
const SEARCHABLE = 6;
const PAGE_ROWS = 25;

export function LiveTimeline({
  slug,
  incidentId,
  initial,
  canEdit,
  canExtract,
  now: fromServer,
}: {
  slug: string;
  incidentId: string;
  /** The server's list as it rendered the page. */
  initial: TimelineRow[];
  canEdit: boolean;
  /** Whether the server has a chat model to read events from pasted text (step 6.2). */
  canExtract: boolean;
  /** The time as the server rendered the page. */
  now: number;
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
  const extraction = useExtraction({
    url: `${incidentUrl}/extract`,
    incidentId,
    onAccept: (event) => outbox.add(event),
  });
  // The timeline can be behind another tab.
  useTabRows("timeline", saved, saved.length);
  useTabMark(
    "timeline",
    pending.some((item) => item.state === "failed")
      ? ", an event was not saved"
      : pending.some((item) => item.state === "waiting")
        ? ", an event is not sent yet"
        : extraction.undecided > 0
          ? ", proposed events to review"
          : undefined,
  );
  const list = useRef<HTMLOListElement>(null);
  useArrivals(list, saved);
  const [view, change] = useTimelineView();
  const staying = useStaying();
  const add = (event: NewEvent) => {
    staying.keep(event.id);
    pages.reveal(event.id);
    outbox.add(event);
  };
  const changeView = (next: Partial<TimelineView>) => {
    if (!("oldestFirst" in next)) staying.forget();
    pages.toFirst();
    change(next);
  };

  // The list as shown: saved rows, and this page's unsent ones not among them yet.
  const savedIds = new Set(saved.map((row) => row.id));
  const shown = saved.filter(
    (row) => staying.has(row.id) || inTimelineView(row, view),
  );
  const events: Shown[] = [
    ...shown,
    ...pending.filter((item) => !savedIds.has(item.id)),
  ].sort(byOccurredAt);
  if (!view.oldestFirst) events.reverse();
  const narrowed = isNarrowed(view);
  const pages = usePages(events, {
    list: "events",
    what: "events",
    usual: PAGE_ROWS,
    editing: staying.editing,
    headingId: HEADING,
  });

  const now = useNow(fromServer);
  const local = useHydrated();
  const timed = pages.items.map((event) => ({
    event,
    time: eventTime(event.occurredAt, now, local),
  }));

  return (
    <Card
      id={HEADING}
      title="Timeline"
      about={
        saved.length === 0
          ? undefined
          : narrowed
            ? `${shown.length} of ${saved.length}`
            : saved.length
      }
      action={
        canEdit && (
          <div className="flex shrink-0 items-center gap-1">
            {canExtract && <ExtractEvents extraction={extraction} />}
            <AddTimelineEvent incidentId={incidentId} onAdd={add} />
          </div>
        )
      }
    >
      {!listening && !live.refused && (
        <p className="px-4 pb-3 text-[13px] text-muted-foreground">
          Offline: others' new events appear when the connection is back. Events
          you add are kept here and sent then; edit and delete need a
          connection.
        </p>
      )}
      <ListProblem live={live} what="the timeline" />
      {(saved.length >= SEARCHABLE || narrowed) && (
        <TimelineToolbar view={view} onChange={changeView} />
      )}
      {events.length > 0 ? (
        // One flat list, the day inside its first event: an event that moves to another day keeps
        // its place in React, and with it the form someone has open on it.
        <ol ref={list} className="border-t py-2">
          {timed.map(({ event, time }, i) => {
            const day =
              time.day !== timed[i - 1]?.time.day ? time.day : undefined;
            const joined =
              i + 1 < timed.length && time.day === timed[i + 1]?.time.day;
            return "state" in event ? (
              <PendingEvent
                key={event.id}
                event={event}
                time={time}
                day={day}
                joined={joined}
                onRetry={() => outbox.retry(event.id)}
                onDiscard={() => outbox.discard(event.id)}
              />
            ) : (
              <SavedEvent
                key={event.id}
                slug={slug}
                event={event}
                time={time}
                day={day}
                joined={joined}
                search={view.q}
                canEdit={canEdit}
                onEditing={staying.onEditing}
                onDeleted={() => live.remove(event.id)}
              />
            );
          })}
        </ol>
      ) : narrowed && saved.length > 0 ? (
        <NoMatch what="events" onClear={() => changeView(EVERYTHING)} />
      ) : (
        <Nothing>
          Nothing written down yet. The timeline is what happened and when:
          alerts, what people and agents tried, and what it changed.
        </Nothing>
      )}
      {pages.pager}
    </Card>
  );
}

type Shown = TimelineRow | Pending;

interface Placed {
  time: ReturnType<typeof eventTime>;
  /** The heading above it, on the first event of a day. */
  day?: string;
  /** Another event of the same day follows. */
  joined: boolean;
}

/** One event on the line: the day it starts, who wrote it, and the thread to the next one. */
function Entry({
  id,
  day,
  joined,
  avatar,
  children,
}: Omit<Placed, "time"> & {
  id?: string;
  avatar: ReactNode;
  children: ReactNode;
}) {
  return (
    <li data-row={id} className="px-4 text-sm">
      {day && (
        <h3 className="pt-2.5 pb-1.5 text-[13px] font-medium text-muted-foreground">
          {day}
        </h3>
      )}
      <div className="relative flex gap-3 py-2">
        {joined && (
          <span
            aria-hidden="true"
            className="absolute top-9.5 -bottom-1 left-3 w-px bg-input"
          />
        )}
        {avatar}
        <div className="flex min-w-0 flex-1 flex-col gap-1">{children}</div>
      </div>
    </li>
  );
}

function Clock({ iso, time }: { iso: string; time: Placed["time"] }) {
  return (
    <time
      dateTime={iso}
      title={time.full}
      className="text-[13px] whitespace-nowrap text-muted-foreground tabular-nums"
    >
      {time.clock}
    </time>
  );
}

function EventType({ type }: { type: string }) {
  const config = EVENT_TYPE_CONFIG[type as TimelineEventType];
  if (!config) return type;
  const { label, icon: Icon, colour } = config;
  return (
    <span className="flex items-center gap-1 text-[13px] text-muted-foreground">
      <Icon aria-hidden="true" className={`size-3.5 ${colour}`} />
      {label}
    </span>
  );
}

function SavedEvent({
  slug,
  event,
  time,
  day,
  joined,
  search,
  canEdit,
  onEditing,
  onDeleted,
}: Placed & {
  slug: string;
  event: TimelineRow;
  search: string;
  canEdit: boolean;
  onEditing: (id: string, open: boolean) => void;
  onDeleted: () => void;
}) {
  const { editing, button, open, close } = useRowEditing(event.id, onEditing);
  return (
    <Entry
      id={event.id}
      day={day}
      joined={joined}
      avatar={
        <Avatar
          id={event.createdById}
          name={event.createdByName}
          type={event.createdByType}
        />
      }
    >
      <div className="flex items-start gap-2">
        <div className="flex min-h-6 min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <span className="min-w-0 font-medium wrap-anywhere">
            <Highlight text={event.createdByName} search={search} />
          </span>
          {event.createdByType === "agent" && (
            <Badge variant="agent">Agent</Badge>
          )}
          <EventType type={event.eventType} />
          <Clock iso={event.occurredAt} time={time} />
        </div>
        {canEdit && !editing && (
          <RowTools
            about={event.body.slice(0, 80)}
            editButton={button}
            onEdit={open}
            remove={{
              question: "Delete this event?",
              action: deleteTimelineEventAction,
              fields: { slug, timelineEventId: event.id },
              onDone: onDeleted,
              focusId: HEADING,
            }}
          />
        )}
      </div>
      {editing ? (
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
      ) : (
        <>
          <LongText text={event.body} search={search} />
          {event.updatedByName && (
            <p className="text-xs wrap-anywhere text-muted-foreground">
              Edited by <Highlight text={event.updatedByName} search={search} />
              {event.updatedByType === "agent" && " (agent)"}
            </p>
          )}
        </>
      )}
    </Entry>
  );
}

/** An event this page added that the server has not confirmed yet. */
function PendingEvent({
  event,
  time,
  day,
  joined,
  onRetry,
  onDiscard,
}: Placed & {
  event: Pending;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  const { dialog, ask } = useConfirm();
  return (
    <Entry
      day={day}
      joined={joined}
      avatar={
        <span
          aria-hidden="true"
          className={`flex size-6 shrink-0 items-center justify-center rounded-full [&_svg]:size-3.5 ${event.state === "failed" ? "bg-destructive-tint text-destructive-foreground" : "bg-secondary text-muted-foreground"}`}
        >
          {event.state === "failed" ? <TriangleAlertIcon /> : <ClockIcon />}
        </span>
      }
    >
      <div className="flex min-h-6 flex-wrap items-center gap-x-2.5 gap-y-0.5">
        <span role="status" className="font-medium">
          {event.state === "sending"
            ? "Sending…"
            : event.state === "waiting"
              ? "Not sent yet: it is sent when the connection is back."
              : "Not saved"}
        </span>
        <EventType type={event.eventType} />
        <Clock iso={event.occurredAt} time={time} />
      </div>
      <LongText text={event.body} className="text-muted-foreground" />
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
    </Entry>
  );
}
