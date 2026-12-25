"use client";

import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { toast } from "sonner";
import type { FormAction } from "@/components/action-form";
import { useConfirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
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

/** The "Add" button of a card and whether its form is open. */
export function useAdding() {
  const [adding, setAdding] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!adding) return;
    form.current
      ?.querySelector<HTMLElement>(
        // A dropdown has a hidden input of its own.
        "textarea, input:not([type=hidden], [aria-hidden])",
      )
      ?.focus();
  }, [adding]);
  return {
    form,
    adding,
    addButton: (what: string) => (
      <Button
        ref={button}
        variant="ghost"
        size="sm"
        aria-expanded={adding}
        onClick={() => setAdding(!adding)}
      >
        <PlusIcon aria-hidden="true" />
        Add
        <span className="sr-only"> {what}</span>
      </Button>
    ),
    close: () => {
      setAdding(false);
      button.current?.focus();
    },
  };
}

/** Where the add form opens. Closed, it is only hidden: what was typed is still there. */
export function AddArea({
  form,
  adding,
  children,
}: {
  form: RefObject<HTMLDivElement | null>;
  adding: boolean;
  children: ReactNode;
}) {
  return (
    <div ref={form} hidden={!adding} className="border-t p-4">
      {children}
    </div>
  );
}
