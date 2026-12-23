"use server";

import {
  decidePostmortemSuggestion,
  requestPostmortemDraft,
} from "@incidex/core";
import { type ActionState, toActionState } from "@/lib/action-state";
import { requireActorFromForm } from "@/lib/session";

/**
 * Queues an AI draft of the empty sections, or of the one `section`, replacing its text (step
 * 6.5). The text arrives in the shared document.
 */
export async function draftPostmortemAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await requestPostmortemDraft(actor, {
      incidentId: formData.get("incidentId"),
      section: formData.get("section") ?? undefined,
    });
  } catch (error) {
    return toActionState(error);
  }
  return { ok: "Starting." };
}

/**
 * Accepts or dismisses an agent's suggestion. Only one person's decision succeeds; the page adds
 * the accepted text to the section after that.
 */
export async function decidePostmortemSuggestionAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await decidePostmortemSuggestion(actor, {
      suggestionId: formData.get("suggestionId"),
      decision: formData.get("decision"),
    });
  } catch (error) {
    return toActionState(error);
  }
  return { ok: "Saved." };
}
