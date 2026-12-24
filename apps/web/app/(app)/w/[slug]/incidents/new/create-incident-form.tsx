"use client";

import { SEVERITIES } from "@incidex/shared";
import { useActionState } from "react";
import { createIncidentAction } from "@/actions/incidents";
import { FormMessage } from "@/components/action-form";
import { LocalDateTimeInput } from "@/components/local-datetime-input";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";

export function CreateIncidentForm({ slug }: { slug: string }) {
  const [state, action, pending] = useActionState(createIncidentAction, {});
  const errors = state.fieldErrors ?? {};
  const values = state.values ?? {};

  return (
    <form action={action} className="flex max-w-xl flex-col gap-4">
      <input type="hidden" name="slug" value={slug} />

      <label className="flex flex-col gap-1 text-sm font-medium">
        Title
        <input
          name="title"
          defaultValue={values.title}
          aria-invalid={Boolean(errors.title)}
          className={fieldClass}
        />
        <FieldError message={errors.title} />
      </label>

      <label className="flex flex-col gap-1 text-sm font-medium">
        Severity
        <select
          name="severity"
          defaultValue={values.severity ?? "SEV3"}
          aria-invalid={Boolean(errors.severity)}
          className={fieldClass}
        >
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <FieldError message={errors.severity} />
      </label>

      <label
        htmlFor="startedAt"
        className="flex flex-col gap-1 text-sm font-medium"
      >
        Started at (leave empty for now)
        {/* Local time in the browser, submitted as an ISO instant (the server knows only UTC). */}
        <LocalDateTimeInput
          id="startedAt"
          name="startedAt"
          defaultIso={values.startedAt}
          label="Started at"
          invalid={Boolean(errors.startedAt)}
        />
        <FieldError message={errors.startedAt} />
      </label>

      <label className="flex flex-col gap-1 text-sm font-medium">
        Description
        <textarea
          name="description"
          rows={6}
          defaultValue={values.description}
          aria-invalid={Boolean(errors.description)}
          className={fieldClass}
        />
        <FieldError message={errors.description} />
      </label>

      <FormMessage
        state={{ ...state, error: state.fieldErrors ? undefined : state.error }}
      />
      {/* Disabled while saving, so a double click cannot open two incidents. */}
      <Button type="submit" disabled={pending}>
        {pending ? "Opening…" : "Open incident"}
      </Button>
    </form>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <span className="text-xs font-normal text-destructive-foreground">
      {message}
    </span>
  );
}
