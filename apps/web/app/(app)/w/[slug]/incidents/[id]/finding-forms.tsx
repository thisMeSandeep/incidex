"use client";

import { FINDING_CONFIDENCES, FINDING_KINDS } from "@incidex/shared";
import { useActionState } from "react";
import { addFindingAction } from "@/actions/findings";
import { FormMessage } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { reachable } from "@/lib/reachable";

export const KIND_LABELS: Record<string, string> = {
  hypothesis: "Hypothesis",
  root_cause: "Root cause",
};

/** Kind, confidence, statement and evidence, shared by the add and edit forms. */
export function FindingFields({
  state,
  defaults,
}: {
  state: ActionState;
  defaults: Record<string, string>;
}) {
  const errors = state.fieldErrors ?? {};
  // A select gets this as its key too: React's reset would put back the option it was first
  // rendered with, not the new default.
  const value = (name: string) => state.values?.[name] ?? defaults[name];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex flex-col gap-1">
          <select
            key={value("kind")}
            name="kind"
            aria-label="Kind"
            defaultValue={value("kind")}
            aria-invalid={Boolean(errors.kind)}
            className={fieldClass}
          >
            {FINDING_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <FieldError message={errors.kind} />
        </div>
        <div className="flex flex-col gap-1">
          <select
            key={value("confidence")}
            name="confidence"
            aria-label="Confidence"
            defaultValue={value("confidence")}
            aria-invalid={Boolean(errors.confidence)}
            className={fieldClass}
          >
            {FINDING_CONFIDENCES.map((c) => (
              <option key={c} value={c}>
                {c} confidence
              </option>
            ))}
          </select>
          <FieldError message={errors.confidence} />
        </div>
      </div>
      <textarea
        name="statement"
        rows={2}
        placeholder="What you think caused it"
        aria-label="Finding"
        defaultValue={value("statement")}
        aria-invalid={Boolean(errors.statement)}
        className={fieldClass}
      />
      <FieldError message={errors.statement} />
      <textarea
        name="evidence"
        rows={3}
        placeholder="Evidence: log lines, metrics, links (optional)"
        aria-label="Evidence"
        defaultValue={value("evidence")}
        aria-invalid={Boolean(errors.evidence)}
        className={`${fieldClass} font-mono`}
      />
      <FieldError message={errors.evidence} />
    </div>
  );
}

export function AddFindingForm({
  slug,
  incidentId,
  onClose,
}: {
  slug: string;
  incidentId: string;
  onClose: () => void;
}) {
  const [state, action, pending] = useActionState(
    reachable(addFindingAction),
    {},
  );
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="incidentId" value={incidentId} />
      <FindingFields
        state={state}
        defaults={{
          kind: "hypothesis",
          statement: "",
          confidence: "medium",
          evidence: "",
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Adding…" : "Add finding"}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Close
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
