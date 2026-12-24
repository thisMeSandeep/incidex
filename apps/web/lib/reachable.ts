// A server action is a fetch: offline, its promise rejects, and a form bound with
// useActionState would hand that to the error page (step 4.7). Wrapped, the form shows a
// message instead and keeps what was typed.
import type { ActionState } from "@/lib/action-state";

export const OFFLINE_MESSAGE =
  "This needs a connection to Incidex. Nothing was changed: try again when you are back online.";

/** Sent, but no answer came: it may have been saved. Saying "nothing changed" could be false. */
export const NO_ANSWER_MESSAGE =
  "The connection dropped before Incidex answered, so this may already be saved. Check before you try again.";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

export function reachable(action: Action): Action {
  return async (state, formData) => {
    const failed = (error: string): ActionState => ({
      error,
      // React resets the form after the action; these keep what was typed.
      values: Object.fromEntries(
        [...formData].filter(
          (entry): entry is [string, string] =>
            typeof entry[1] === "string" && !entry[0].startsWith("$"),
        ),
      ),
    });
    if (!navigator.onLine) return failed(OFFLINE_MESSAGE);
    try {
      return await action(state, formData);
    } catch (error) {
      // fetch fails with a TypeError when the network is gone; anything else is a real error.
      if (error instanceof TypeError) return failed(NO_ANSWER_MESSAGE);
      throw error;
    }
  };
}
