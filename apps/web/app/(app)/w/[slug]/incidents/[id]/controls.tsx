"use client";

import { useActionState, useEffect, useRef } from "react";
import { updateIncidentAction } from "@/actions/incidents";
import { FormMessage } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";

type Ids = { slug: string; incidentId: string };

/**
 * A dropdown that saves as soon as it changes, sending only its own field. Render it with
 * `key={value}`: after a save (anyone's) the page refreshes, and the new key remounts the
 * dropdown on the saved value. Without it, a dropdown the person already touched would keep
 * showing their old choice.
 */
export function FieldSelect({
  slug,
  incidentId,
  name,
  label,
  value,
  options,
}: Ids & {
  name: "status" | "severity" | "commanderId";
  label: string;
  value: string;
  options: { value: string; label: string }[];
}) {
  const [state, action, pending] = useActionState(updateIncidentAction, {});
  const form = useRef<HTMLFormElement>(null);
  // A refused change (e.g. the chosen commander was just made a viewer) puts it back.
  useEffect(() => {
    if (state.error) form.current?.reset();
  }, [state]);

  return (
    <form ref={form} action={action} className="flex flex-col gap-1">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="incidentId" value={incidentId} />
      <label className="flex flex-col gap-1 text-sm font-medium">
        {label}
        <select
          name={name}
          defaultValue={value}
          disabled={pending}
          onChange={() => form.current?.requestSubmit()}
          className={fieldClass}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      {state.error && (
        <span className="text-xs text-destructive-foreground">
          {state.fieldErrors?.[name] ?? state.error}
        </span>
      )}
    </form>
  );
}

/**
 * Title and description, saved together. Hidden `original_*` fields carry the values this
 * page loaded, and the action sends only the fields that differ, so fixing a typo in the
 * title never writes back a stale description over a teammate's newer one.
 */
export function DetailsForm({
  slug,
  incidentId,
  title,
  description,
}: Ids & { title: string; description: string }) {
  const [state, action, pending] = useActionState(updateIncidentAction, {});
  const errors = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="incidentId" value={incidentId} />
      <input type="hidden" name="original_title" value={title} />
      <input type="hidden" name="original_description" value={description} />
      <label className="flex flex-col gap-1 text-sm font-medium">
        Title
        <input
          name="title"
          defaultValue={state.values?.title ?? title}
          aria-invalid={Boolean(errors.title)}
          className={fieldClass}
        />
        {errors.title && (
          <span className="text-xs font-normal text-destructive-foreground">
            {errors.title}
          </span>
        )}
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Description
        <textarea
          name="description"
          rows={6}
          defaultValue={state.values?.description ?? description}
          aria-invalid={Boolean(errors.description)}
          className={fieldClass}
        />
        {errors.description && (
          <span className="text-xs font-normal text-destructive-foreground">
            {errors.description}
          </span>
        )}
      </label>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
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
