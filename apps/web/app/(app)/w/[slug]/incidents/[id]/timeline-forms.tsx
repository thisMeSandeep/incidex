"use client";

import {
  addTimelineEventSchema,
  firstFieldErrors,
  TIMELINE_EVENT_TYPES,
  uuidv7,
} from "@incidex/shared";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { FormMessage } from "@/components/action-form";
import { Field } from "@/components/field";
import { LocalDateTimeInput } from "@/components/local-datetime-input";
import { Modal } from "@/components/modal";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { EVENT_TYPE_CONFIG } from "@/lib/incident-config";
import type { NewEvent } from "./outbox";

type EventValues = { occurredAt: string; eventType: string; body: string };

/**
 * Checks an event with the schema the server uses. Returns it, or what the form should show, with
 * the values typed so far.
 */
export function checkEvent(
  values: EventValues,
  incidentId: string,
):
  | { event: Omit<NewEvent, "id" | "occurredAt"> & { occurredAt?: Date } }
  | { event?: undefined; state: ActionState } {
  const parsed = addTimelineEventSchema.safeParse({
    incidentId,
    ...values,
    occurredAt: values.occurredAt || undefined,
  });
  if (parsed.success) {
    const { occurredAt, eventType, body } = parsed.data;
    return { event: { occurredAt, eventType, body } };
  }
  return {
    state: {
      error: "Check the highlighted fields.",
      fieldErrors: firstFieldErrors(parsed.error),
      values,
    },
  };
}

/** What a form made of `Fields` holds. */
export function eventValues(form: HTMLFormElement): EventValues {
  const data = new FormData(form);
  const text = (name: string) => String(data.get(name) ?? "");
  return {
    occurredAt: text("occurredAt"),
    eventType: text("eventType"),
    body: text("body"),
  };
}

/** Text, type and time, shared by the add, edit and proposal forms. */
export function Fields({
  state,
  defaults,
  timeHint,
}: {
  state: ActionState;
  defaults: Record<string, string>;
  timeHint?: string;
}) {
  const errors = state.fieldErrors ?? {};
  // After a failed save, show what was typed (React resets the form after an action).
  const value = (name: string) => state.values?.[name] ?? defaults[name];
  return (
    <div className="flex flex-col gap-3">
      <Field label="What happened" error={errors.body}>
        {(id) => (
          <textarea
            id={id}
            name="body"
            rows={3}
            placeholder="Rolled back to v2.13, errors are falling"
            defaultValue={value("body")}
            aria-invalid={Boolean(errors.body)}
            aria-keyshortcuts="Control+Enter Meta+Enter"
            onKeyDown={(event) => {
              if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) {
                return;
              }
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }}
            // Grows with what is typed; a pasted log scrolls.
            className={`${fieldClass} field-sizing-content max-h-80 min-h-20 w-full`}
          />
        )}
      </Field>
      <div className="flex flex-wrap items-start gap-3">
        <Field label="Type" error={errors.eventType}>
          {(id) => (
            <SelectField
              id={id}
              name="eventType"
              defaultValue={value("eventType")}
              invalid={Boolean(errors.eventType)}
              options={TIMELINE_EVENT_TYPES.map((type) => ({
                value: type,
                label: EVENT_TYPE_CONFIG[type].label,
              }))}
            />
          )}
        </Field>
        <Field
          label="When it happened"
          hint={timeHint}
          error={errors.occurredAt}
          className="max-sm:flex-1 max-sm:basis-52"
        >
          {(id) => (
            <LocalDateTimeInput
              id={id}
              name="occurredAt"
              defaultIso={value("occurredAt")}
              label="When it happened"
              invalid={Boolean(errors.occurredAt)}
            />
          )}
        </Field>
      </div>
    </div>
  );
}

/**
 * Adds an event through the page's outbox (step 4.7): checked here with the same schema the
 * server uses, then shown at once and sent, now or when the connection is back.
 */
export function AddTimelineEvent({
  incidentId,
  onAdd,
}: {
  incidentId: string;
  onAdd: (event: NewEvent) => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<ActionState>({});
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Add an event"
      description="What happened, or what someone did about it."
      trigger={
        <Button size="sm">
          <PlusIcon aria-hidden="true" />
          Add event
        </Button>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(submitted) => {
          submitted.preventDefault();
          // React passes this on from a modal to what is around its button.
          submitted.stopPropagation();
          const form = submitted.currentTarget;
          const read = checkEvent(eventValues(form), incidentId);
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
          setOpen(false);
        }}
      >
        {/* Remounted after a refusal, so the fields show what was typed. */}
        <Fields
          key={JSON.stringify(state.values ?? {})}
          state={state}
          defaults={{ occurredAt: "", eventType: "action", body: "" }}
          timeHint="empty means now"
        />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <FormMessage
            state={{
              ...state,
              error: state.fieldErrors ? undefined : state.error,
            }}
          />
          <Button type="submit">Add event</Button>
        </div>
      </form>
    </Modal>
  );
}
