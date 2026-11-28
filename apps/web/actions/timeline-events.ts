"use server";

import {
  addTimelineEvent,
  deleteTimelineEvent,
  updateTimelineEvent,
} from "@incidex/core";
import { refresh } from "next/cache";
import {
  type ActionState,
  changedFields,
  formValues,
  toActionState,
} from "@/lib/action-state";
import { requireActorFromForm } from "@/lib/session";

// No permission checks here: core checks the actor's role on every call.

export async function addTimelineEventAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  const field = (name: string) => formData.get(name) ?? undefined;
  try {
    await addTimelineEvent(actor, {
      incidentId: field("incidentId"),
      // ISO, converted from the person's local time in the browser; blank means now.
      occurredAt: field("occurredAt"),
      eventType: field("eventType"),
      body: field("body"),
    });
  } catch (error) {
    return { ...toActionState(error), values: formValues(formData) };
  }
  refresh();
  return { ok: "Added." };
}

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
