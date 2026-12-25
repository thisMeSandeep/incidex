"use client";

import { FINDING_CONFIDENCES, FINDING_KINDS } from "@incidex/shared";
import { useActionState } from "react";
import { addFindingAction } from "@/actions/findings";
import { FormMessage } from "@/components/action-form";
import { SelectField } from "@/components/select-field";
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
  const value = (name: string) => state.values?.[name] ?? defaults[name];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex flex-col gap-1">
          <SelectField
            name="kind"
            label="Kind"
            defaultValue={value("kind")}
            invalid={Boolean(errors.kind)}
            options={FINDING_KINDS.map((k) => ({
              value: k,
              label: KIND_LABELS[k] ?? k,
            }))}
          />
          <FieldError message={errors.kind} />
        </div>
        <div className="flex flex-col gap-1">
          <SelectField
            name="confidence"
            label="Confidence"
            defaultValue={value("confidence")}
            invalid={Boolean(errors.confidence)}
            options={FINDING_CONFIDENCES.map((c) => ({
              value: c,
              label: `${c} confidence`,
            }))}
          />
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
