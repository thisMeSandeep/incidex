"use client";

import { TIMELINE_EVENT_TYPES } from "@incidex/shared";
import { useActionState } from "react";
import {
  addTimelineEventAction,
  updateTimelineEventAction,
} from "@/actions/timeline-events";
import {
  buttonClasses,
  FormMessage,
  inputClass,
} from "@/components/action-form";
import { LocalDateTimeInput } from "@/components/local-datetime-input";
import type { ActionState } from "@/lib/action-state";

type Defaults = { occurredAt: string; eventType: string; body: string };

/** Time, type and text, shared by the add and edit forms. */
function Fields({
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
            className={inputClass}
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
        className={inputClass}
      />
      <FieldError message={errors.body} />
    </div>
  );
}

export function AddTimelineEventForm({
  slug,
  incidentId,
}: {
  slug: string;
  incidentId: string;
}) {
  const [state, action, pending] = useActionState(addTimelineEventAction, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="incidentId" value={incidentId} />
      <p className="text-xs text-zinc-500">Leave the time empty for now.</p>
      <Fields
        state={state}
        defaults={{ occurredAt: "", eventType: "action", body: "" }}
      />
      <div className="flex items-center gap-3">
        {/* Disabled while saving, so a double click adds one event, not two. */}
        <button
          type="submit"
          disabled={pending}
          className={buttonClasses.primary}
        >
          {pending ? "Adding…" : "Add event"}
        </button>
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
    updateTimelineEventAction,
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
        <button
          type="submit"
          disabled={pending}
          className={buttonClasses.secondary}
        >
          {pending ? "Saving…" : "Save"}
        </button>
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
  return <span className="text-xs text-red-600">{message}</span>;
}
