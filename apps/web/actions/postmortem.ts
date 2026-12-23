"use server";

import { requestPostmortemDraft } from "@incidex/core";
import { type ActionState, toActionState } from "@/lib/action-state";
import { requireActorFromForm } from "@/lib/session";

/** Queues an AI draft of the empty sections; the text arrives in the shared document. */
export async function draftPostmortemAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await requestPostmortemDraft(actor, {
      incidentId: formData.get("incidentId"),
    });
  } catch (error) {
    return toActionState(error);
  }
  return { ok: "Starting." };
}
