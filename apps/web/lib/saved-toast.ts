// Saving an edit rebuilds its form on the saved values (`key={updatedAt}`), and a message in
// the form goes with the old one before anyone reads it. A toast outlives the form.
import { toast } from "sonner";
import type { ActionState } from "@/lib/action-state";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

/** Shows the action's success message as a toast; errors stay in the form. */
export function savedToast(action: Action): Action {
  return async (state, formData) => {
    const { ok, ...rest } = await action(state, formData);
    if (ok) toast.success(ok);
    return rest;
  };
}
