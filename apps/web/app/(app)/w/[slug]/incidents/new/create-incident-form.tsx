"use client";

import {
  INCIDENT_DESCRIPTION_MAX,
  INCIDENT_TITLE_MAX,
  SEVERITIES,
} from "@incidex/shared";
import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { createIncidentAction } from "@/actions/incidents";
import { FormMessage } from "@/components/action-form";
import { SeverityBadge } from "@/components/incident-look";
import { LocalDateTimeInput } from "@/components/local-datetime-input";
import { Button, buttonVariants } from "@/components/ui/button";
import { fieldClass, Input } from "@/components/ui/input";
import { SEVERITY_CONFIG } from "@/lib/incident-config";
import { reachable } from "@/lib/reachable";

const create = reachable(createIncidentAction);

export function CreateIncidentForm({ slug }: { slug: string }) {
  const [state, action, pending] = useActionState(create, {});
  const errors = state.fieldErrors ?? {};
  const values = state.values ?? {};
  const form = useRef<HTMLFormElement>(null);
  // Ready to type at once. Not on a touch screen, where the keyboard would cover the form, and not
  // when the person is already somewhere else on the page.
  useEffect(() => {
    if (
      document.activeElement === document.body &&
      !window.matchMedia("(pointer: coarse)").matches
    ) {
      form.current?.querySelector<HTMLElement>("#title")?.focus();
    }
  }, []);
  // After a refused submit: to the first field that needs changing.
  useEffect(() => {
    if (state.fieldErrors) {
      form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
    }
  }, [state]);

  return (
    <form
      ref={form}
      action={action}
      className="min-w-0 rounded-xl border bg-card text-sm"
    >
      <input type="hidden" name="slug" value={slug} />
      <div className="flex flex-col gap-6 p-4 @3xl:p-5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="title" className="font-medium">
            What is wrong?
          </label>
          <Input
            id="title"
            name="title"
            placeholder="Checkout API returns 502"
            maxLength={INCIDENT_TITLE_MAX}
            autoComplete="off"
            defaultValue={values.title}
            aria-invalid={Boolean(errors.title)}
            aria-describedby={errors.title ? "title-error" : undefined}
            className="w-full"
          />
          <FieldError id="title-error" message={errors.title} />
        </div>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 font-medium">How bad is it?</legend>
          <div className="divide-y divide-border overflow-hidden rounded-lg border border-input bg-card">
            {SEVERITIES.map((severity) => (
              <label
                key={severity}
                className="flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors duration-150 ease-quiet hover:bg-secondary has-checked:bg-secondary has-focus-visible:outline has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring pointer-coarse:min-h-11"
              >
                <input
                  type="radio"
                  name="severity"
                  value={severity}
                  defaultChecked={severity === (values.severity ?? "SEV3")}
                  className="size-4 shrink-0 accent-primary outline-none"
                />
                {/* One width, so the descriptions line up. */}
                <span className="flex w-12 shrink-0">
                  <SeverityBadge severity={severity} />
                </span>
                <span className="text-muted-foreground">
                  {SEVERITY_CONFIG[severity].meaning}
                </span>
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Not sure? Pick the closest. It can be changed at any time.
          </p>
          <FieldError id="severity-error" message={errors.severity} />
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="description" className="font-medium">
            What do you know so far?{" "}
            <span className="font-normal text-muted-foreground">
              (optional)
            </span>
          </label>
          <textarea
            id="description"
            name="description"
            rows={5}
            placeholder="What people see, since when, and what changed just before."
            maxLength={INCIDENT_DESCRIPTION_MAX}
            defaultValue={values.description}
            aria-invalid={Boolean(errors.description)}
            aria-describedby={
              errors.description ? "description-error" : undefined
            }
            className={fieldClass}
          />
          <FieldError id="description-error" message={errors.description} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="startedAt" className="font-medium">
            When did it start?{" "}
            <span className="font-normal text-muted-foreground">
              (leave empty if it was just now)
            </span>
          </label>
          {/* Local time in the browser, submitted as an ISO instant (the server knows only UTC). */}
          <div className="flex">
            <LocalDateTimeInput
              id="startedAt"
              name="startedAt"
              defaultIso={values.startedAt}
              label="When did it start?"
              invalid={Boolean(errors.startedAt)}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            The start time can't be changed later.
          </p>
          <FieldError id="startedAt-error" message={errors.startedAt} />
        </div>
      </div>

      <div className="flex flex-col gap-3 border-t px-4 py-3 @3xl:px-5">
        <FormMessage
          state={{
            ...state,
            error: state.fieldErrors ? undefined : state.error,
          }}
        />
        <div className="flex items-center gap-2">
          {/* Disabled while saving, so a double click cannot open two incidents. */}
          <Button type="submit" disabled={pending}>
            {pending ? "Opening…" : "Open incident"}
          </Button>
          <Link
            href={`/w/${slug}/incidents`}
            className={buttonVariants({ variant: "ghost" })}
          >
            Cancel
          </Link>
        </div>
      </div>
    </form>
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <span id={id} className="text-xs text-destructive-foreground">
      {message}
    </span>
  );
}
