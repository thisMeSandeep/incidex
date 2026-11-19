"use client";

import { SEVERITIES } from "@incidex/shared";
import { useActionState, useState } from "react";
import { createIncidentAction } from "@/actions/incidents";
import {
  buttonClasses,
  FormMessage,
  inputClass,
} from "@/components/action-form";

/** "2026-11-19T10:30" in the browser's time zone, as a datetime-local input expects. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function CreateIncidentForm({ slug }: { slug: string }) {
  const [state, action, pending] = useActionState(createIncidentAction, {});
  const errors = state.fieldErrors ?? {};
  const values = state.values ?? {};

  // The visible field is local time with no zone; the server only knows UTC. The browser
  // converts it to an ISO instant, which is what gets submitted.
  const [startedAt, setStartedAt] = useState(values.startedAt ?? "");

  return (
    <form action={action} className="flex max-w-xl flex-col gap-4">
      <input type="hidden" name="slug" value={slug} />

      <label className="flex flex-col gap-1 text-sm font-medium">
        Title
        <input
          name="title"
          defaultValue={values.title}
          aria-invalid={Boolean(errors.title)}
          className={inputClass}
        />
        <FieldError message={errors.title} />
      </label>

      <label className="flex flex-col gap-1 text-sm font-medium">
        Severity
        <select
          name="severity"
          defaultValue={values.severity ?? "SEV3"}
          aria-invalid={Boolean(errors.severity)}
          className={inputClass}
        >
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <FieldError message={errors.severity} />
      </label>

      <label className="flex flex-col gap-1 text-sm font-medium">
        Started at (leave empty for now)
        <input
          type="datetime-local"
          defaultValue={values.startedAt ? toLocalInput(values.startedAt) : ""}
          onChange={(e) => {
            const d = new Date(e.target.value);
            setStartedAt(Number.isNaN(d.getTime()) ? "" : d.toISOString());
          }}
          aria-invalid={Boolean(errors.startedAt)}
          className={inputClass}
        />
        <input type="hidden" name="startedAt" value={startedAt} />
        <FieldError message={errors.startedAt} />
      </label>

      <label className="flex flex-col gap-1 text-sm font-medium">
        Description
        <textarea
          name="description"
          rows={6}
          defaultValue={values.description}
          aria-invalid={Boolean(errors.description)}
          className={inputClass}
        />
        <FieldError message={errors.description} />
      </label>

      <FormMessage
        state={{ ...state, error: state.fieldErrors ? undefined : state.error }}
      />
      {/* Disabled while saving, so a double click cannot open two incidents. */}
      <button
        type="submit"
        disabled={pending}
        className={buttonClasses.primary}
      >
        {pending ? "Opening…" : "Open incident"}
      </button>
    </form>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <span className="text-xs font-normal text-red-600">{message}</span>;
}
