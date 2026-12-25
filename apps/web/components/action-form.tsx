"use client";

import { type ReactNode, useActionState } from "react";
import { type Question, useConfirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/action-state";
import { reachable } from "@/lib/reachable";

export type FormAction = (
  state: ActionState,
  formData: FormData,
) => Promise<ActionState>;

const BUTTONS = {
  primary: {},
  secondary: { variant: "outline", size: "sm" },
  danger: { variant: "destructive", size: "sm" },
} as const;

/**
 * A form bound to a server action, showing its error or success message. Usable from server
 * components: every prop is serializable (a server action reference counts as one).
 */
export function ActionForm({
  action,
  hidden = {},
  label,
  about,
  icon,
  pendingLabel,
  variant = "primary",
  confirm,
  children,
  className = "flex flex-col gap-2",
}: {
  action: FormAction;
  hidden?: Record<string, string>;
  label: string;
  /** What it is about, for a screen reader that hears only the button. */
  about?: string;
  icon?: ReactNode;
  pendingLabel?: string;
  variant?: "primary" | "secondary" | "danger";
  /** Ask before submitting. The button that says yes repeats `label`, unless given. */
  confirm?: Omit<Question, "action"> & { action?: string };
  /** Static inputs rendered before the button. */
  children?: ReactNode;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(reachable(action), {});
  const { dialog, askBeforeSubmit } = useConfirm();
  return (
    <>
      <form
        action={formAction}
        className={className}
        onSubmit={(event) => {
          if (confirm) askBeforeSubmit(event, { action: label, ...confirm });
        }}
      >
        {Object.entries(hidden).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        {children}
        <Button type="submit" disabled={pending} {...BUTTONS[variant]}>
          {icon}
          {pending ? (pendingLabel ?? `${label}…`) : label}
          {about && <span className="sr-only"> {about}</span>}
        </Button>
        <FormMessage state={state} />
      </form>
      {dialog}
    </>
  );
}

export function FormMessage({ state }: { state: ActionState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-sm text-destructive-foreground">
        {state.error}
      </p>
    );
  }
  if (state.ok) {
    return (
      <p role="status" className="text-sm text-success-foreground">
        {state.ok}
      </p>
    );
  }
  return null;
}
