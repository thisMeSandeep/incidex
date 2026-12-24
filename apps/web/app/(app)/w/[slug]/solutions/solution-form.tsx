"use client";

import { useActionState, useId } from "react";
import {
  recordSolutionAction,
  updateSolutionAction,
} from "@/actions/solutions";
import { FormMessage } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import type { IncidentOption } from "@/lib/incident-choices";
import { reachable } from "@/lib/reachable";
import { savedToast } from "@/lib/saved-toast";

export interface SolutionDefaults {
  incidentId: string;
  title: string;
  symptoms: string;
  rootCause: string;
  fix: string;
  link: string;
  /** "pool, postgres" */
  tags: string;
}

/**
 * Records a new solution, or edits one (with `solutionId`; sends only what changed, through
 * hidden original_* fields, so saving never writes back a stale copy of someone else's edit).
 */
export function SolutionForm({
  slug,
  solutionId,
  defaults,
  incidents,
}: {
  slug: string;
  solutionId?: string;
  defaults: SolutionDefaults;
  /** What the incident select offers: recent incidents, and the current link. */
  incidents: IncidentOption[];
}) {
  const editing = solutionId !== undefined;
  // Unique per form, so labels point at their own field.
  const formId = useId();
  const [state, action, pending] = useActionState(
    reachable(
      editing ? savedToast(updateSolutionAction) : recordSolutionAction,
    ),
    {},
  );
  const errors = state.fieldErrors ?? {};
  const value = (name: keyof SolutionDefaults) =>
    state.values?.[name] ?? defaults[name];

  return (
    <form action={action} className="flex max-w-2xl flex-col gap-4">
      <input type="hidden" name="slug" value={slug} />
      {editing && (
        <>
          <input type="hidden" name="solutionId" value={solutionId} />
          {Object.entries(defaults).map(([name, original]) => (
            <input
              key={name}
              type="hidden"
              name={`original_${name}`}
              value={original}
            />
          ))}
        </>
      )}

      <Field formId={formId} name="title" label="Title" error={errors.title}>
        <input
          id={`${formId}-title`}
          name="title"
          defaultValue={value("title")}
          placeholder="Checkout 500s: connection pool too small after v2.14"
          aria-invalid={Boolean(errors.title)}
          className={fieldClass}
        />
      </Field>

      <Field
        formId={formId}
        name="incidentId"
        label="Incident"
        error={errors.incidentId}
      >
        <select
          id={`${formId}-incidentId`}
          name="incidentId"
          defaultValue={value("incidentId")}
          aria-invalid={Boolean(errors.incidentId)}
          className={fieldClass}
        >
          <option value="">No incident</option>
          {incidents.map((incident) => (
            <option key={incident.id} value={incident.id}>
              {incident.title}
            </option>
          ))}
        </select>
      </Field>

      <Field
        formId={formId}
        name="symptoms"
        label="Symptoms: what it looked like (quote the exact errors)"
        error={errors.symptoms}
      >
        <textarea
          id={`${formId}-symptoms`}
          name="symptoms"
          rows={4}
          defaultValue={value("symptoms")}
          aria-invalid={Boolean(errors.symptoms)}
          className={`${fieldClass} font-mono`}
        />
      </Field>

      <Field
        formId={formId}
        name="rootCause"
        label="Root cause (optional)"
        error={errors.rootCause}
      >
        <textarea
          id={`${formId}-rootCause`}
          name="rootCause"
          rows={3}
          defaultValue={value("rootCause")}
          aria-invalid={Boolean(errors.rootCause)}
          className={fieldClass}
        />
      </Field>

      <Field
        formId={formId}
        name="fix"
        label="Fix: what fixed it, specific enough to repeat"
        error={errors.fix}
      >
        <textarea
          id={`${formId}-fix`}
          name="fix"
          rows={4}
          defaultValue={value("fix")}
          aria-invalid={Boolean(errors.fix)}
          className={fieldClass}
        />
      </Field>

      <Field
        formId={formId}
        name="link"
        label="Commit or pull request link (optional)"
        error={errors.link}
      >
        <input
          id={`${formId}-link`}
          name="link"
          type="url"
          defaultValue={value("link")}
          placeholder="https://github.com/acme/api/pull/42"
          aria-invalid={Boolean(errors.link)}
          className={fieldClass}
        />
      </Field>

      <Field
        formId={formId}
        name="tags"
        label="Tags, separated by commas (optional)"
        error={errors.tags}
      >
        <input
          id={`${formId}-tags`}
          name="tags"
          defaultValue={value("tags")}
          placeholder="postgres, connection-pool"
          aria-invalid={Boolean(errors.tags)}
          className={fieldClass}
        />
      </Field>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {editing
            ? pending
              ? "Saving…"
              : "Save"
            : pending
              ? "Recording…"
              : "Record solution"}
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

function Field({
  formId,
  name,
  label,
  error,
  children,
}: {
  formId: string;
  name: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label htmlFor={`${formId}-${name}`} className="font-medium">
        {label}
      </label>
      {children}
      {error && (
        <span className="text-xs text-destructive-foreground">{error}</span>
      )}
    </div>
  );
}
