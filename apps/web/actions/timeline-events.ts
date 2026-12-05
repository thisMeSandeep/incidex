"use server";

import { deleteTimelineEvent, updateTimelineEvent } from "@incidex/core";
import { refresh } from "next/cache";
import {
  type ActionState,
  changedFields,
  formValues,
  toActionState,
} from "@/lib/action-state";
import { requireActorFromForm } from "@/lib/session";

// No permission checks here: core checks the actor's role on every call.

// Adding goes through the page's outbox and POST /api/w/<slug>/incidents/<id>/timeline
// (step 4.7), which can tell a lost answer from a refusal; editing and deleting stay here.

/** Saves the fields that changed (see changedFields). */
export async function updateTimelineEventAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  const changes = changedFields(formData, ["occurredAt", "eventType", "body"]);
  if (Object.keys(changes).length === 0) return { ok: "No changes." };
  try {
    await updateTimelineEvent(actor, {
      timelineEventId: formData.get("timelineEventId"),
      ...changes,
    });
  } catch (error) {
    return { ...toActionState(error), values: formValues(formData) };
  }
  refresh();
  return { ok: "Saved." };
}

export async function deleteTimelineEventAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await deleteTimelineEvent(actor, {
      timelineEventId: formData.get("timelineEventId"),
    });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return {};
}
