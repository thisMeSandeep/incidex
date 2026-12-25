"use client";

import { startTransition, useActionState } from "react";
import { toast } from "sonner";
import type { FormAction } from "@/components/action-form";
import { reachable } from "@/lib/reachable";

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
