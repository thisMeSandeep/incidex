"use client";

import { type ReactNode, useActionState } from "react";
import type { ActionState } from "@/lib/action-state";
import { reachable } from "@/lib/reachable";

export type FormAction = (
  state: ActionState,
  formData: FormData,
) => Promise<ActionState>;

/**
 * A form bound to a server action, showing its error or success message. Usable from server
 * components: every prop is serializable (a server action reference counts as one).
 */
export function ActionForm({
  action,
  hidden = {},
  label,
  pendingLabel,
  variant = "primary",
  confirm,
  children,
  className = "flex flex-col gap-2",
}: {
  action: FormAction;
  hidden?: Record<string, string>;
  label: string;
  pendingLabel?: string;
  variant?: "primary" | "secondary" | "danger";
  /** Ask the browser to confirm before submitting. */
  confirm?: string;
  /** Static inputs rendered before the button. */
  children?: ReactNode;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(reachable(action), {});
  return (
    <form
      action={formAction}
      className={className}
      onSubmit={(event) => {
        if (confirm && !window.confirm(confirm)) event.preventDefault();
      }}
    >
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
      <button
        type="submit"
        disabled={pending}
        className={buttonClasses[variant]}
      >
        {pending ? (pendingLabel ?? `${label}…`) : label}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function FormMessage({ state }: { state: ActionState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-sm text-red-600">
        {state.error}
      </p>
    );
  }
  if (state.ok) {
    return (
      <p role="status" className="text-sm text-green-700 dark:text-green-400">
        {state.ok}
      </p>
    );
  }
  return null;
}

export const buttonClasses = {
  primary:
    "w-fit rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300",
  secondary:
    "w-fit rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900",
  danger:
    "w-fit rounded-md border border-red-300 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950",
};

export const inputClass =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm aria-invalid:border-red-500 dark:border-zinc-700";
