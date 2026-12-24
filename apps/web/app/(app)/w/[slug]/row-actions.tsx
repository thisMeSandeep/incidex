"use client";

import { useRef, useTransition } from "react";
import { toast } from "sonner";
import { setActionItemDoneAction } from "@/actions/action-items";
import { takeCommandAction } from "@/actions/incidents";
import type { FormAction } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import { reachable } from "@/lib/reachable";

const send = (action: FormAction, fields: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return reachable(action)({}, data);
};

/**
 * One press, then the button is gone: the answer is a toast, and the keyboard's
 * place moves to `focusId` instead of falling back to the top of the page.
 */
function RowButton({
  label,
  about,
  focusId,
  run,
}: {
  label: string;
  /** Which row, for a screen reader that hears only the button. */
  about: string;
  focusId: string;
  run: () => Promise<boolean>;
}) {
  const [pending, start] = useTransition();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <Button
      ref={button}
      variant="outline"
      size="sm"
      disabled={pending}
      focusableWhenDisabled
      className="relative text-foreground"
      aria-label={`${label}: ${about}`}
      onClick={() =>
        start(async () => {
          const gone = await run();
          if (gone && document.activeElement === button.current) {
            document.getElementById(focusId)?.focus({ preventScroll: true });
          }
        })
      }
    >
      {label}
    </Button>
  );
}

export function TakeCommand({
  slug,
  incidentId,
  title,
  focusId,
}: {
  slug: string;
  incidentId: string;
  title: string;
  focusId: string;
}) {
  return (
    <RowButton
      label="Take command"
      about={title}
      focusId={focusId}
      run={async () => {
        const { ok, error } = await send(takeCommandAction, {
          slug,
          incidentId,
        });
        if (error) toast.error(error, { description: title });
        else toast.success(ok, { description: title });
        return !error;
      }}
    />
  );
}

export function MarkDone({
  slug,
  actionItemId,
  title,
  focusId,
}: {
  slug: string;
  actionItemId: string;
  title: string;
  focusId: string;
}) {
  const setDone = async (done: boolean) => {
    const { error } = await send(setActionItemDoneAction, {
      slug,
      actionItemId,
      done: String(done),
    });
    if (error) toast.error(error, { description: title });
    return !error;
  };
  return (
    <RowButton
      label="Mark done"
      about={title}
      focusId={focusId}
      run={async () => {
        const saved = await setDone(true);
        if (saved) {
          toast.success("Marked done.", {
            description: title,
            action: { label: "Undo", onClick: () => void setDone(false) },
          });
        }
        return saved;
      }}
    />
  );
}
