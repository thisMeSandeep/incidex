"use client";

import type { PostmortemState } from "@incidex/core";
import { PencilIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  deleteIncidentAction,
  updateIncidentAction,
} from "@/actions/incidents";
import { ActionForm } from "@/components/action-form";
import { EditForm, useEditing } from "@/components/edit-form";
import { LocalTime } from "@/components/local-time";
import { Button, buttonVariants } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import { duration } from "@/lib/duration";
import { useNow } from "@/lib/use-now";
import { IncidentProblem, useIncident } from "./live-incident";

/** What broke, since when, and the way to its postmortem. Scrolls away; the bar below stays. */
export function IncidentHeader({
  canWrite,
  canDelete,
  postmortem,
  now: fromServer,
}: {
  canWrite: boolean;
  canDelete: boolean;
  /** As the server rendered the page; a change of status is seen here. */
  postmortem: PostmortemState;
  now: number;
}) {
  const { slug, incident } = useIncident();
  const now = useNow(fromServer);
  const { editing, button, open, close } = useEditing();
  const started = Date.parse(incident.startedAt);
  const resolved = incident.status === "resolved";

  return (
    <header className="flex flex-col gap-4">
      <Link
        href={`/w/${slug}/incidents`}
        className="self-start text-sm text-muted-foreground transition-colors duration-150 ease-quiet hover:text-foreground"
      >
        ← Incidents
      </Link>
      <IncidentProblem />
      {editing ? (
        <div className="rounded-xl border bg-card p-4">
          <EditForm
            action={updateIncidentAction}
            hidden={{ slug, incidentId: incident.id }}
            values={{
              title: incident.title,
              description: incident.description,
            }}
            names={{ title: "the title", description: "the description" }}
            onClose={close}
          >
            {(state, loaded) => (
              <>
                <TextField
                  label="Title"
                  error={state.fieldErrors?.title}
                  field={(props) => (
                    <input
                      name="title"
                      defaultValue={state.values?.title ?? loaded.title}
                      {...props}
                    />
                  )}
                />
                <TextField
                  label="Description"
                  error={state.fieldErrors?.description}
                  field={(props) => (
                    <textarea
                      name="description"
                      rows={6}
                      defaultValue={
                        state.values?.description ?? loaded.description
                      }
                      {...props}
                    />
                  )}
                />
              </>
            )}
          </EditForm>
        </div>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 @xl:flex-nowrap">
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="text-[22px] leading-tight font-medium tracking-tight text-balance wrap-anywhere @xl:text-[28px]">
              {incident.title}
            </h1>
            <p className="text-[13px] text-muted-foreground">
              {resolved && incident.resolvedAt ? (
                <>
                  Resolved <LocalTime value={incident.resolvedAt} />, after{" "}
                  {duration(Date.parse(incident.resolvedAt) - started)}.
                </>
              ) : (
                <>
                  Open for {duration(now - started)}, since{" "}
                  <LocalTime value={incident.startedAt} />.
                </>
              )}{" "}
              Opened by {incident.createdByName}
              {incident.createdByType === "agent" && " (agent)"}.
            </p>
            {incident.description && (
              <Clamped key={incident.id} text={incident.description} />
            )}
          </div>
          <div className="flex shrink-0 flex-wrap items-start gap-2">
            {canWrite && (
              <Button ref={button} variant="outline" size="sm" onClick={open}>
                <PencilIcon aria-hidden="true" />
                Edit
                <span className="sr-only"> title and description</span>
              </Button>
            )}
            {canDelete && (
              <ActionForm
                action={deleteIncidentAction}
                hidden={{ slug, incidentId: incident.id }}
                label="Delete"
                pendingLabel="Deleting…"
                about="this incident"
                icon={<Trash2Icon aria-hidden="true" />}
                variant="danger"
                confirm={{
                  title: `Delete “${incident.title}”?`,
                  description:
                    "Its timeline, findings, notes, action items and postmortem are deleted for everyone. Solutions recorded on it are kept. This cannot be undone.",
                  action: "Delete incident",
                }}
              />
            )}
            {(resolved || postmortem !== "unavailable") && (
              <Link
                href={`/w/${slug}/incidents/${incident.id}/postmortem`}
                className={buttonVariants({
                  variant: resolved ? "default" : "outline",
                  size: "sm",
                })}
              >
                Open postmortem
              </Link>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

function TextField({
  label,
  error,
  field,
}: {
  label: string;
  error?: string;
  field: (props: {
    className: string;
    "aria-invalid": boolean;
  }) => React.ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: `field` renders the control inside it.
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      {field({ className: fieldClass, "aria-invalid": Boolean(error) })}
      {error && (
        <span className="text-xs font-normal text-destructive-foreground">
          {error}
        </span>
      )}
    </label>
  );
}

/** Three lines of a long text, and the rest on request. */
function Clamped({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  const [cut, setCut] = useState(false);
  const paragraph = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const element = paragraph.current;
    if (!element || all) return;
    // Also called once at the start, and when a new text or width changes the size.
    const observer = new ResizeObserver(() =>
      setCut(element.scrollHeight > element.clientHeight + 1),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [all]);
  return (
    <div className="flex max-w-prose flex-col items-start gap-1">
      <p
        ref={paragraph}
        className={`text-sm whitespace-pre-wrap wrap-anywhere text-prose ${all ? "" : "line-clamp-3"}`}
      >
        {text}
      </p>
      {(cut || all) && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="cursor-pointer text-[13px] text-muted-foreground underline decoration-input underline-offset-2 transition-colors duration-150 ease-quiet hover:text-foreground pointer-coarse:py-2"
        >
          {all ? "Show less" : "Show all"}
        </button>
      )}
    </div>
  );
}
