"use server";

import {
  createActionItem,
  deleteActionItem,
  NotFound,
  setActionItemDone,
  updateActionItem,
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

export async function createActionItemAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  const field = (name: string) => formData.get(name) ?? undefined;
  let id: string;
  try {
    ({ id } = await createActionItem(actor, {
      incidentId: field("incidentId"),
      title: field("title"),
      ownerId: field("ownerId"),
      dueDate: field("dueDate"),
    }));
  } catch (error) {
    return { ...toActionState(error), values: formValues(formData) };
  }
  refresh();
  return { ok: "Action item added.", id };
}

/** Saves the fields that changed (see changedFields). */
export async function updateActionItemAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  const changes = changedFields(formData, ["title", "ownerId", "dueDate"]);
  if (Object.keys(changes).length === 0) return { ok: "No changes." };
  try {
    await updateActionItem(actor, {
      actionItemId: formData.get("actionItemId"),
      ...changes,
    });
  } catch (error) {
    return { ...toActionState(error), values: formValues(formData) };
  }
  refresh();
  return { ok: "Saved." };
}

export async function setActionItemDoneAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await setActionItemDone(actor, {
      actionItemId: formData.get("actionItemId"),
      done: formData.get("done"),
    });
  } catch (error) {
    // Deleted meanwhile: the row goes away with the message.
    if (error instanceof NotFound) refresh();
    return toActionState(error);
  }
  refresh();
  return {};
}

export async function deleteActionItemAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await deleteActionItem(actor, {
      actionItemId: formData.get("actionItemId"),
    });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return {};
}
