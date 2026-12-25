"use client";

import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { createActionItemAction } from "@/actions/action-items";
import { FormMessage } from "@/components/action-form";
import { Field } from "@/components/field";
import { Modal } from "@/components/modal";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { useAddForm } from "@/lib/use-add-form";

export type Owner = { userId: string; name: string };

/** Title, owner and due date inputs, shared by the add and edit forms. */
export function ActionItemFields({
  state,
  owners,
  defaults,
}: {
  state: ActionState;
  owners: Owner[];
  defaults: Record<string, string>;
}) {
  const errors = state.fieldErrors ?? {};
  // After a failed save, show what was typed (React resets the form after an action).
  const value = (name: string) => state.values?.[name] ?? defaults[name];
  return (
    <div className="flex flex-wrap items-start gap-3">
      <Field label="Title" error={errors.title} className="flex-1 basis-full">
        {(id) => (
          <Input
            id={id}
            name="title"
            placeholder="What needs doing"
            defaultValue={value("title")}
            aria-invalid={Boolean(errors.title)}
          />
        )}
      </Field>
      <Field label="Owner" error={errors.ownerId}>
        {(id) => (
          <SelectField
            id={id}
            name="ownerId"
            defaultValue={value("ownerId")}
            invalid={Boolean(errors.ownerId)}
            options={[
              { value: "", label: "No owner" },
              ...owners.map((o) => ({ value: o.userId, label: o.name })),
            ]}
          />
        )}
      </Field>
      <Field label="Due date" hint="optional" error={errors.dueDate}>
        {(id) => (
          // A calendar day: the browser sends "2026-12-01", with no time zone to shift.
          <Input
            id={id}
            type="date"
            name="dueDate"
            defaultValue={value("dueDate")}
            aria-invalid={Boolean(errors.dueDate)}
          />
        )}
      </Field>
    </div>
  );
}

export function AddActionItem({
  slug,
  incidentId,
  owners,
  onAdded,
}: {
  slug: string;
  incidentId: string;
  owners: Owner[];
  onAdded: (id: string | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useAddForm(createActionItemAction, (id) => {
    setOpen(false);
    onAdded(id);
  });
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      title="Add an action item"
      description="Work that should happen after the fix."
      trigger={
        <Button size="sm">
          <PlusIcon aria-hidden="true" />
          Add action item
        </Button>
      }
    >
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="incidentId" value={incidentId} />
        <ActionItemFields
          state={state}
          owners={owners}
          defaults={{ title: "", ownerId: "", dueDate: "" }}
        />
        <div className="flex flex-wrap items-center justify-end gap-3">
          <FormMessage
            state={{ error: state.fieldErrors ? undefined : state.error }}
          />
          <Button type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add action item"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
