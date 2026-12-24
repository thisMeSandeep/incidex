import type { ActionState } from "@/lib/action-state";
import { reachable } from "@/lib/reachable";

/** Runs a form's server action from a button or a menu. Offline is an answer too, not a crash. */
export function sendAction(
  action: (state: ActionState, formData: FormData) => Promise<ActionState>,
  fields: Record<string, string>,
): Promise<ActionState> {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return reachable(action)({}, data);
}
