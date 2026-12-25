"use client";

import Link from "next/link";
import { useActionState } from "react";
import { recordSolutionAction } from "@/actions/solutions";
import { FormMessage } from "@/components/action-form";
import { Field, helpId } from "@/components/field";
import { QueryProvider } from "@/components/query-provider";
import { Button, buttonVariants } from "@/components/ui/button";
import { fieldClass, Input } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import type { IncidentOption } from "@/lib/incident-choices";
import { reachable } from "@/lib/reachable";
import { IncidentPicker } from "./incident-picker";

const area = `${fieldClass} field-sizing-content max-h-96`;

/** What a solution holds, for the record and the edit form. */
export function SolutionFields({
  slug,
  state,
  defaults,
  incident,
}: {
  slug: string;
  state: ActionState;
  defaults: Record<string, string>;
  incident?: IncidentOption;
}) {
  const errors = state.fieldErrors ?? {};
  const field = (id: string, name: string) => ({
    id,
    name,
    defaultValue: state.values?.[name] ?? defaults[name],
    "aria-invalid": Boolean(errors[name]),
    "aria-describedby": helpId(id),
  });
  return (
    <div className="flex flex-col gap-5">
      <Field
        label="Title"
        help="The problem and its cause in one line, as someone would search for it."
        error={errors.title}
      >
        {(id) => (
          <Input
            {...field(id, "title")}
            placeholder="Checkout 500s: connection pool too small after v2.14"
          />
        )}
      </Field>
      <Field
        label="Symptoms"
        help="What it looked like. Paste the exact error: the next person will search for it."
        error={errors.symptoms}
      >
        {(id) => (
          <textarea
            {...field(id, "symptoms")}
            rows={3}
            className={`${area} min-h-20 font-mono`}
          />
        )}
      </Field>
      <Field
        label="Fix"
        help="What to do, specific enough to repeat: the command, the setting, the value."
        error={errors.fix}
      >
        {(id) => (
          <textarea
            {...field(id, "fix")}
            rows={3}
            className={`${area} min-h-20`}
          />
        )}
      </Field>
      <Field
        label="Root cause"
        hint="optional"
        help="Why it happened. Leave it empty if nobody knows yet."
        error={errors.rootCause}
      >
        {(id) => (
          <textarea
            {...field(id, "rootCause")}
            rows={2}
            className={`${area} min-h-16`}
          />
        )}
      </Field>
      <Field
        label="Incident"
        hint="optional"
        help="The one it solved. The solution then shows on its page."
        error={errors.incidentId}
      >
        {(id) => (
          <IncidentPicker
            id={id}
            slug={slug}
            initial={incident}
            invalid={Boolean(errors.incidentId)}
            describedBy={helpId(id)}
          />
        )}
      </Field>
      <div className="grid items-start gap-5 @xl:grid-cols-2">
        <Field
          label="Link"
          hint="optional"
          help="The commit or pull request."
          error={errors.link}
        >
          {(id) => (
            <Input
              {...field(id, "link")}
              // Not type="url": the browser's own message would keep the form from being sent.
              inputMode="url"
              placeholder="https://github.com/acme/api/pull/42"
            />
          )}
        </Field>
        <Field
          label="Tags"
          hint="optional"
          help="Up to ten, with commas between."
          error={errors.tags}
        >
          {(id) => (
            <Input
              {...field(id, "tags")}
              placeholder="postgres, connection-pool"
            />
          )}
        </Field>
      </div>
    </div>
  );
}

/** Records a new solution. */
export function RecordSolution({
  slug,
  incident,
}: {
  slug: string;
  /** Chosen at the start: the page came from this incident. */
  incident?: IncidentOption;
}) {
  const [state, action, pending] = useActionState(
    reachable(recordSolutionAction),
    {},
  );
  return (
    <QueryProvider>
      <form
        action={action}
        noValidate
        className="flex flex-col gap-5 rounded-xl border bg-card p-5"
      >
        <input type="hidden" name="slug" value={slug} />
        <SolutionFields
          slug={slug}
          state={state}
          defaults={{}}
          incident={incident}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending}>
            {pending ? "Recording…" : "Record solution"}
          </Button>
          <Link
            href={
              incident
                ? `/w/${slug}/incidents/${incident.id}?tab=fixes`
                : `/w/${slug}/solutions`
            }
            className={buttonVariants({ variant: "outline" })}
          >
            Cancel
          </Link>
          <FormMessage state={state} />
        </div>
      </form>
    </QueryProvider>
  );
}
