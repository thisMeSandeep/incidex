"use client";

import { useActionState } from "react";
import {
  createActionItemAction,
  updateActionItemAction,
} from "@/actions/action-items";
import { FormMessage } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import type { ActionState } from "@/lib/action-state";
import { savedToast } from "@/lib/saved-toast";

type Owner = { userId: string; name: string };

/** Title, owner and due date inputs, shared by the add and edit forms. */
function Fields({
  state,
  owners,
  defaults,
}: {
  state: ActionState;
  owners: Owner[];
  defaults: { title: string; ownerId: string; dueDate: string };
}) {
  const errors = state.fieldErrors ?? {};
  // After a failed save, show what was typed (React resets the form after an action).
  const value = (name: keyof typeof defaults) =>
    state.values?.[name] ?? defaults[name];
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
}: {
  slug: string;
  incidentId: string;
  owners: Owner[];
}) {
  const [state, action, pending] = useActionState(createActionItemAction, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="incidentId" value={incidentId} />
      <Fields
        state={state}
        owners={owners}
        defaults={{ title: "", ownerId: "", dueDate: "" }}
      />
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add action item"}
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

/** Edits one item; sends only what changed (hidden original_* fields). */
export function EditActionItemForm({
  slug,
  item,
  owners,
}: {
  slug: string;
  item: {
    id: string;
    title: string;
    ownerId: string | null;
    dueDate: string | null;
  };
  owners: Owner[];
}) {
  const [state, action, pending] = useActionState(
    savedToast(updateActionItemAction),
    {},
  );
  const loaded = {
    title: item.title,
    ownerId: item.ownerId ?? "",
    dueDate: item.dueDate ?? "",
  };
  return (
    <form action={action} className="flex flex-col gap-2 pt-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="actionItemId" value={item.id} />
      {Object.entries(loaded).map(([name, value]) => (
        <input
          key={name}
          type="hidden"
          name={`original_${name}`}
          value={value}
        />
      ))}
      <Fields state={state} owners={owners} defaults={loaded} />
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
