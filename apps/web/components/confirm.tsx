"use client";

import { type FormEvent, type ReactNode, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

export interface Question {
  title: string;
  /** What happens, and whether it can be undone. */
  description?: string;
  /** The button that says yes: a verb, like "Delete". */
  action: string;
  /** It destroys nothing: the button is not red. */
  harmless?: boolean;
}

/**
 * Asks before something that cannot be undone, in place of window.confirm. Render `dialog`
 * outside the form it protects. If this component goes away while the question is open
 * (someone else deleted the row), the question goes with it and nothing happens.
 */
export function useConfirm(): {
  dialog: ReactNode;
  ask: (question: Question) => Promise<boolean>;
  /** For a form's onSubmit: holds the submit back until the person says yes. */
  askBeforeSubmit: (
    event: FormEvent<HTMLFormElement>,
    question: Question,
  ) => void;
} {
  const [open, setOpen] = useState(false);
  // Kept after closing, so the text does not vanish while the dialog fades out.
  const [question, setQuestion] = useState<Question>();
  const answer = useRef<(yes: boolean) => void>(undefined);
  const confirmed = useRef(false);

  const ask = (next: Question) =>
    new Promise<boolean>((resolve) => {
      answer.current = resolve;
      setQuestion(next);
      setOpen(true);
    });

  /** Only the first answer counts: a double click, or Escape right after a click, adds none. */
  function close(yes: boolean) {
    setOpen(false);
    answer.current?.(yes);
    answer.current = undefined;
  }

  function askBeforeSubmit(event: FormEvent<HTMLFormElement>, next: Question) {
    if (confirmed.current) {
      confirmed.current = false;
      return;
    }
    event.preventDefault();
    const form = event.currentTarget;
    void ask(next).then((yes) => {
      if (!yes || !form.isConnected) return;
      confirmed.current = true;
      form.requestSubmit();
    });
  }

  const dialog = (
    <AlertDialog open={open} onOpenChange={(next) => !next && close(false)}>
      <AlertDialogContent>
        <AlertDialogTitle>{question?.title}</AlertDialogTitle>
        {question?.description && (
          <AlertDialogDescription>
            {question.description}
          </AlertDialogDescription>
        )}
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          {/* First, so it has the focus when the dialog opens: Enter pressed by habit is safe. */}
          <AlertDialogClose render={<Button variant="outline" />}>
            Cancel
          </AlertDialogClose>
          <Button
            variant={question?.harmless ? "default" : "destructive"}
            onClick={() => close(true)}
          >
            {question?.action}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { dialog, ask, askBeforeSubmit };
}
