"use client";

import { FINDING_CONFIDENCES, FINDING_KINDS } from "@incidex/shared";
import { useActionState } from "react";
import { addFindingAction, updateFindingAction } from "@/actions/findings";
import { FormMessage } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { savedToast } from "@/lib/saved-toast";

type Defaults = {
  kind: string;
  statement: string;
  confidence: string;
  evidence: string;
};

// Not exported: a "use client" module gives server components references, not values.
const KIND_LABELS: Record<string, string> = {
  hypothesis: "Hypothesis",
  root_cause: "Root cause",
};

/** Kind, confidence, statement and evidence, shared by the add and edit forms. */
function Fields({
  state,
  defaults,
}: {
  state: ActionState;
  defaults: Defaults;
}) {
  const errors = state.fieldErrors ?? {};
  const value = (name: keyof Defaults) =>
    state.values?.[name] ?? defaults[name];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-start gap-2">
        <div className="flex flex-col gap-1">
          <select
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
}: {
  slug: string;
  incidentId: string;
}) {
  const [state, action, pending] = useActionState(addFindingAction, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="incidentId" value={incidentId} />
      <Fields
        state={state}
        defaults={{
          kind: "hypothesis",
          statement: "",
          confidence: "medium",
          evidence: "",
        }}
      />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add finding"}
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

/** Edits one finding; sends only what changed (hidden original_* fields). */
export function EditFindingForm({
  slug,
  finding,
}: {
  slug: string;
  finding: { id: string } & Defaults;
}) {
  const [state, action, pending] = useActionState(
    savedToast(updateFindingAction),
    {},
  );
  const loaded: Defaults = {
    kind: finding.kind,
    statement: finding.statement,
    confidence: finding.confidence,
    evidence: finding.evidence,
  };
  return (
    <form action={action} className="flex flex-col gap-2 pt-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="findingId" value={finding.id} />
      {Object.entries(loaded).map(([name, value]) => (
        <input
          key={name}
          type="hidden"
          name={`original_${name}`}
          value={value}
        />
      ))}
      <Fields state={state} defaults={loaded} />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending} variant="outline" size="sm">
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

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <span className="text-xs text-destructive-foreground">{message}</span>;
}
