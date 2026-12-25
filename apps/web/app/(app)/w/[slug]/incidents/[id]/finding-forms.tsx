"use client";

import { FINDING_CONFIDENCES, FINDING_KINDS } from "@incidex/shared";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { addFindingAction } from "@/actions/findings";
import { FormMessage } from "@/components/action-form";
import { Field } from "@/components/field";
import { Modal } from "@/components/modal";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { KIND_LABELS } from "@/lib/findings-view";
import { useAddForm } from "@/lib/use-add-form";

/** Statement, kind, confidence and evidence, shared by the add and edit forms. */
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
    <div className="flex flex-col gap-3">
      <Field label="Finding" error={errors.statement}>
        {(id) => (
          <textarea
            id={id}
            name="statement"
            rows={2}
            placeholder="What you think caused it"
            defaultValue={value("statement")}
            aria-invalid={Boolean(errors.statement)}
            className={`${fieldClass} field-sizing-content max-h-60 min-h-16`}
          />
        )}
      </Field>
      <div className="flex flex-wrap items-start gap-3">
        <Field label="Kind" error={errors.kind}>
          {(id) => (
            <SelectField
              id={id}
              name="kind"
              defaultValue={value("kind")}
              invalid={Boolean(errors.kind)}
              options={FINDING_KINDS.map((kind) => ({
                value: kind,
                label: KIND_LABELS[kind],
              }))}
            />
          )}
        </Field>
        <Field label="Confidence" error={errors.confidence}>
          {(id) => (
            <SelectField
              id={id}
              name="confidence"
              defaultValue={value("confidence")}
              invalid={Boolean(errors.confidence)}
              options={FINDING_CONFIDENCES.map((confidence) => ({
                value: confidence,
                label: `${confidence} confidence`,
              }))}
            />
          )}
        </Field>
      </div>
      <Field label="Evidence" hint="optional" error={errors.evidence}>
        {(id) => (
          <textarea
            id={id}
            name="evidence"
            rows={4}
            placeholder="Log lines, metrics, links"
            defaultValue={value("evidence")}
            aria-invalid={Boolean(errors.evidence)}
            className={`${fieldClass} field-sizing-content max-h-80 min-h-24 font-mono`}
          />
        )}
      </Field>
    </div>
  );
}

export function AddFinding({
  slug,
  incidentId,
  onAdded,
}: {
  slug: string;
  incidentId: string;
  onAdded: (id: string | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useAddForm(addFindingAction, (id) => {
    setOpen(false);
    onAdded(id);
  });
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Add a finding"
      description="What you think caused this, how sure you are, and why."
      trigger={
        <Button size="sm">
          <PlusIcon aria-hidden="true" />
          Add finding
        </Button>
      }
    >
      <form action={action} className="flex flex-col gap-4">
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
        <div className="flex flex-wrap items-center justify-end gap-3">
          <FormMessage
            state={{ error: state.fieldErrors ? undefined : state.error }}
          />
          <Button type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add finding"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
