"use client";

import { PencilIcon, Trash2Icon } from "lucide-react";
import {
  type RefObject,
  startTransition,
  useActionState,
  useTransition,
} from "react";
import { toast } from "sonner";
import type { FormAction } from "@/components/action-form";
import { useConfirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
import { reachable } from "@/lib/reachable";
import { sendAction } from "@/lib/send-action";

/** Edit and delete, at the end of a row. */
export function RowTools({
  about,
  editButton,
  onEdit,
  remove,
}: {
  /** Which row, for a screen reader that hears only the button. */
  about: string;
  editButton: RefObject<HTMLButtonElement | null>;
  onEdit: () => void;
  remove: {
    /** "Delete this finding?" */
    question: string;
    action: FormAction;
    fields: Record<string, string>;
    /** Takes the row out of the list without waiting for the live message. */
    onDone: () => void;
    /** The list's heading, where the keyboard goes on from. */
    focusId: string;
  };
}) {
  const { dialog, ask } = useConfirm();
  const [pending, start] = useTransition();
  return (
    <div className="-my-1 -mr-1.5 flex shrink-0">
      <Button
        ref={editButton}
        variant="ghost"
        size="icon"
        aria-label={`Edit: ${about}`}
        title="Edit"
        onClick={onEdit}
      >
        <PencilIcon aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`Delete: ${about}`}
        title="Delete"
        disabled={pending}
        focusableWhenDisabled
        onClick={async () => {
          const yes = await ask({
            title: remove.question,
            description: "This cannot be undone.",
            action: "Delete",
          });
          if (!yes) return;
          start(async () => {
            const { error } = await sendAction(remove.action, remove.fields);
            if (error) {
              toast.error(error);
              return;
            }
            remove.onDone();
            document
              .getElementById(remove.focusId)
              ?.focus({ preventScroll: true });
          });
        }}
      >
        <Trash2Icon aria-hidden="true" />
      </Button>
      {dialog}
    </div>
  );
}

/**
 * The state of a form that adds a row and then closes its modal. A refused one stays open, with
 * the reason and what was typed.
 */
export function useAddForm(
  action: FormAction,
  /** With the new row's id. */
  onAdded: (id: string | undefined) => void,
) {
  return useActionState(
    reachable(async (previous, data) => {
      const { ok, id, ...rest } = await action(previous, data);
      if (ok) {
        // A toast, because the form is gone.
        toast.success(ok);
        startTransition(() => onAdded(id));
      }
      return rest;
    }),
    {},
  );
}
