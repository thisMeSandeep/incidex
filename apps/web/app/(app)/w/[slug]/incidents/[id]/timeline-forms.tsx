"use client";

import {
  addTimelineEventSchema,
  firstFieldErrors,
  TIMELINE_EVENT_TYPES,
  uuidv7,
} from "@incidex/shared";
import { useActionState, useState } from "react";
import { updateTimelineEventAction } from "@/actions/timeline-events";
import { FormMessage } from "@/components/action-form";
import { LocalDateTimeInput } from "@/components/local-datetime-input";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { reachable } from "@/lib/reachable";
import { savedToast } from "@/lib/saved-toast";
import type { NewEvent } from "./outbox";

type Defaults = { occurredAt: string; eventType: string; body: string };

/**
 * Checks a form made of `Fields` with the schema the server uses. Returns the event, or what
 * the form should show, with the values typed so far.
 */
export function readEventForm(
  form: HTMLFormElement,
  incidentId: string,
):
  | { event: Omit<NewEvent, "id" | "occurredAt"> & { occurredAt?: Date } }
  | { event?: undefined; state: ActionState } {
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? "");
  const parsed = addTimelineEventSchema.safeParse({
    incidentId,
    occurredAt: text("occurredAt") || undefined,
    eventType: text("eventType"),
    body: text("body"),
  });
  if (parsed.success) {
    const { occurredAt, eventType, body } = parsed.data;
    return { event: { occurredAt, eventType, body } };
  }
  return {
    state: {
      error: "Check the highlighted fields.",
      fieldErrors: firstFieldErrors(parsed.error),
      values: {
        occurredAt: text("occurredAt"),
        eventType: text("eventType"),
        body: text("body"),
      },
    },
  };
}

/** Time, type and text, shared by the add, edit and proposal forms. */
export function Fields({
  state,
  defaults,
}: {
  state: ActionState;
  defaults: Defaults;
}) {
  const errors = state.fieldErrors ?? {};
  // After a failed save, show what was typed (React resets the form after an action).
  const value = (name: keyof Defaults) =>
    state.values?.[name] ?? defaults[name];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex flex-col gap-1">
          <LocalDateTimeInput
            name="occurredAt"
            defaultIso={value("occurredAt")}
            label="When it happened"
            invalid={Boolean(errors.occurredAt)}
          />
          <FieldError message={errors.occurredAt} />
        </div>
        <div className="flex flex-col gap-1">
          <select
            name="eventType"
            aria-label="Type"
            defaultValue={value("eventType")}
            aria-invalid={Boolean(errors.eventType)}
            className={fieldClass}
          >
            {TIMELINE_EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <FieldError message={errors.eventType} />
        </div>
      </div>
      <textarea
        name="body"
        rows={2}
        placeholder="What happened"
        aria-label="What happened"
        defaultValue={value("body")}
        aria-invalid={Boolean(errors.body)}
        className={fieldClass}
      />
      <FieldError message={errors.body} />
    </div>
  );
}

/**
 * Adds an event through the page's outbox (step 4.7): checked here with the same schema the
 * server uses, then shown at once and sent, now or when the connection is back.
 */
export function AddTimelineEventForm({
  incidentId,
  onAdd,
}: {
  incidentId: string;
  onAdd: (event: NewEvent) => void;
}) {
  const [state, setState] = useState<ActionState>({});
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(submitted) => {
        submitted.preventDefault();
        const form = submitted.currentTarget;
        const read = readEventForm(form, incidentId);
        if (!read.event) {
          setState(read.state);
          return;
        }
        const { occurredAt, eventType, body } = read.event;
        onAdd({
          id: uuidv7(),
          // Blank means the moment of the click, not of a later replay.
          occurredAt: (occurredAt ?? new Date()).toISOString(),
          eventType,
          body,
        });
        setState({});
        form.reset();
      }}
    >
      <p className="text-xs text-muted-foreground">
        Leave the time empty for now.
      </p>
      {/* Remounted after a refusal, so the fields show what was typed. */}
      <Fields
        key={JSON.stringify(state.values ?? {})}
        state={state}
        defaults={{ occurredAt: "", eventType: "action", body: "" }}
      />
      <div className="flex items-center gap-3">
        <Button type="submit">Add event</Button>
        <FormMessage
          state={{
            ...state,
            error: state.fieldErrors ? undefined : state.error,
          }}
        />
      </div>
    </form>
  );
}

/** Edits one event; sends only what changed (hidden original_* fields). */
export function EditTimelineEventForm({
  slug,
  event,
}: {
  slug: string;
  /** Dates as ISO strings, as the live timeline holds them (step 4.5). */
  event: { id: string; occurredAt: string; eventType: string; body: string };
}) {
  const [state, action, pending] = useActionState(
    reachable(savedToast(updateTimelineEventAction)),
    {},
  );
  const loaded = {
    occurredAt: event.occurredAt,
    eventType: event.eventType,
    body: event.body,
  };
  return (
    <form action={action} className="flex flex-col gap-2 pt-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="timelineEventId" value={event.id} />
      {Object.entries(loaded).map(([name, value]) => (
        <input
          key={name}
          type="hidden"
          name={`original_${name}`}
          value={value}
        />
      ))}
      <Fields state={state} defaults={loaded} />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending} variant="outline" size="sm">
          {pending ? "Saving…" : "Save"}
        </Button>
        <FormMessage
          state={{
            ...state,
            error: state.fieldErrors ? undefined : state.error,
          }}
        />
      </div>
    </form>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <span className="text-xs text-destructive-foreground">{message}</span>;
}
