"use server";

import {
  Conflict,
  decidePostmortemSuggestion,
  publishPostmortem,
  requestPostmortemDraft,
  unpublishPostmortem,
} from "@incidex/core";
import { refresh } from "next/cache";
import {
  type ActionState,
  type PublishState,
  toActionState,
} from "@/lib/action-state";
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

/** Publishes the postmortem as this person sees it (step 8.2). */
export async function publishPostmortemAction(
  _state: PublishState,
  formData: FormData,
): Promise<PublishState> {
  const actor = await requireActorFromForm(formData);
  try {
    await publishPostmortem(actor, {
      incidentId: formData.get("incidentId"),
      version: formData.get("version"),
      body: formData.get("body"),
    });
  } catch (error) {
    if (error instanceof Conflict && error.reason === "not_saved_yet") {
      return { error: error.message, notSavedYet: true };
    }
    // Someone else was first: show what they did.
    refresh();
    return toActionState(error);
  }
  refresh();
  return { ok: "Published. Search finds it now." };
}

export async function unpublishPostmortemAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await unpublishPostmortem(actor, {
      incidentId: formData.get("incidentId"),
      version: formData.get("version"),
    });
  } catch (error) {
    refresh();
    return toActionState(error);
  }
  refresh();
  return { ok: "Unpublished." };
}
