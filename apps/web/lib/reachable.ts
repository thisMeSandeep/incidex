// A server action is a fetch: offline, its promise rejects, and a form bound with
// useActionState would hand that to the error page (step 4.7). Wrapped, the form shows a
// message instead and keeps what was typed.
import type { ActionState } from "@/lib/action-state";

export const OFFLINE_MESSAGE =
  "This needs a connection to Incidex. Nothing was changed: try again when you are back online.";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

export function reachable(action: Action): Action {
  return async (state, formData) => {
    const offline: ActionState = {
      error: OFFLINE_MESSAGE,
      // React resets the form after the action; these keep what was typed.
      values: Object.fromEntries(
        [...formData].filter(
          (entry): entry is [string, string] =>
            typeof entry[1] === "string" && !entry[0].startsWith("$"),
        ),
      ),
    };
    if (!navigator.onLine) return offline;
    try {
      return await action(state, formData);
    } catch (error) {
      // fetch fails with a TypeError when the network is gone; anything else is a real error.
      if (error instanceof TypeError) return offline;
      throw error;
    }
  };
}
