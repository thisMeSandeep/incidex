"use client";

import { useActionState } from "react";
import { createActionItemAction } from "@/actions/action-items";
import { FormMessage } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { reachable } from "@/lib/reachable";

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
  // A select gets this as its key too: React's reset would put back the option it was first
  // rendered with, not the new default.
  const value = (name: string) => state.values?.[name] ?? defaults[name];
  return (
    <div className="flex flex-wrap items-start gap-2">
      <div className="flex min-w-56 flex-1 flex-col gap-1">
        <input
          name="title"
          placeholder="What needs doing"
          aria-label="Title"
          defaultValue={value("title")}
          aria-invalid={Boolean(errors.title)}
          className={fieldClass}
        />
        <FieldError message={errors.title} />
      </div>
      <div className="flex flex-col gap-1">
        <select
          key={value("ownerId")}
          name="ownerId"
          aria-label="Owner"
          defaultValue={value("ownerId")}
          className={fieldClass}
        >
          <option value="">No owner</option>
          {owners.map((o) => (
            <option key={o.userId} value={o.userId}>
              {o.name}
            </option>
          ))}
        </select>
        <FieldError message={errors.ownerId} />
      </div>
      <div className="flex flex-col gap-1">
        {/* A calendar day: the browser sends "2026-12-01", with no time zone to shift. */}
        <input
          type="date"
          name="dueDate"
          aria-label="Due date"
          defaultValue={value("dueDate")}
          aria-invalid={Boolean(errors.dueDate)}
          className={fieldClass}
        />
        <FieldError message={errors.dueDate} />
      </div>
    </div>
  );
}

export function AddActionItemForm({
  slug,
  incidentId,
  owners,
  onClose,
}: {
  slug: string;
  incidentId: string;
  owners: Owner[];
  onClose: () => void;
}) {
  const [state, action, pending] = useActionState(
    reachable(createActionItemAction),
    {},
  );
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="incidentId" value={incidentId} />
      <ActionItemFields
        state={state}
        owners={owners}
        defaults={{ title: "", ownerId: "", dueDate: "" }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Adding…" : "Add action item"}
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
