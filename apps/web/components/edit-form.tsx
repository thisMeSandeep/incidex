"use client";

import {
  type ReactNode,
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { type FormAction, FormMessage } from "@/components/action-form";
import { Button } from "@/components/ui/button";
import type { ActionState } from "@/lib/action-state";
import { reachable } from "@/lib/reachable";
import { sameText } from "@/lib/same-text";

/** Whether an edit form is open. Closing it gives the keyboard's place back to its button. */
export function useEditing() {
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const closed = useRef(false);
  useEffect(() => {
    if (editing || !closed.current) return;
    closed.current = false;
    // Only if the form had it: the person may have moved on while it was saving.
    if (document.activeElement === document.body) button.current?.focus();
  }, [editing]);
  return {
    editing,
    button,
    open: () => setEditing(true),
    close: () => {
      closed.current = true;
      setEditing(false);
    },
  };
}

/** The same for a row of a list, which then knows to keep the row in view (use-pages.tsx). */
export function useRowEditing(
  id: string,
  onEditing: (id: string, open: boolean) => void,
) {
  const edit = useEditing();
  const { editing } = edit;
  useEffect(() => {
    if (!editing) return;
    onEditing(id, true);
    return () => onEditing(id, false);
  }, [editing, id, onEditing]);
  return edit;
}

interface Props {
  action: FormAction;
  /** The slug and the row's id. */
  hidden: Record<string, string>;
  /** The row's fields as they are now, as the form sends them. */
  values: Record<string, string>;
  /** What to call each field: "the statement". */
  names: Record<string, string>;
  /** Who changed the row last, where that is known. */
  changedBy?: string | null;
  onClose: () => void;
  children: (state: ActionState, defaults: Record<string, string>) => ReactNode;
}

/**
 * Edits one live row (step U.5). Someone else's save never touches what is being typed: the form
 * keeps the values it opened with, says what changed since, and offers the new version. It sends
 * only the fields this person changed (`original_*`, see changedFields).
 */
export function EditForm(props: Props) {
  const [base, setBase] = useState({ values: props.values, version: 0 });
  return (
    <Form
      key={base.version}
      {...props}
      loaded={base.values}
      onReload={() =>
        setBase({ values: props.values, version: base.version + 1 })
      }
    />
  );
}

function Form({
  action,
  hidden,
  values,
  names,
  changedBy,
  onClose,
  children,
  loaded,
  onReload,
}: Props & { loaded: Record<string, string>; onReload: () => void }) {
  const form = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(
    reachable(async (previous, data) => {
      const { ok, ...rest } = await action(previous, data);
      if (ok) {
        // A toast, because the form is gone.
        toast.success(ok);
        startTransition(onClose);
      }
      return rest;
    }),
    {},
  );
  useEffect(() => {
    form.current
      ?.querySelector<HTMLElement>(
        "input:not([type=hidden]), [role=combobox], textarea",
      )
      ?.focus();
  }, []);

  const changed = Object.keys(loaded)
    .filter((name) => !sameText(loaded[name] ?? "", values[name] ?? ""))
    .map((name) => names[name] ?? name);

  return (
    <form ref={form} action={formAction} className="flex flex-col gap-3">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {Object.entries(loaded).map(([name, value]) => (
        <input
          key={name}
          type="hidden"
          name={`original_${name}`}
          value={value}
        />
      ))}
      {children(state, loaded)}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <FormMessage
          state={{ error: state.fieldErrors ? undefined : state.error }}
        />
      </div>
      {/* Below the buttons, so that Save does not move away from under a click. This form's own
          save changes the row a moment before it is done; that is no news. */}
      <div role="status">
        {changed.length > 0 && !pending && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-warning-tint px-3 py-2 text-[13px] text-warning-foreground">
            <p className="min-w-48 flex-1 wrap-anywhere">
              {changedBy ?? "Someone"} changed{" "}
              {new Intl.ListFormat("en").format(changed)} while you were
              editing. Saving replaces that only where you made a change too.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-foreground"
              onClick={onReload}
            >
              Load the new version
            </Button>
          </div>
        )}
      </div>
    </form>
  );
}
