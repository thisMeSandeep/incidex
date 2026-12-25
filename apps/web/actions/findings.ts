"use server";

import { addFinding, deleteFinding, updateFinding } from "@incidex/core";
import { refresh } from "next/cache";
import {
  type ActionState,
  changedFields,
  formValues,
  toActionState,
} from "@/lib/action-state";
import { requireActorFromForm } from "@/lib/session";

// No permission checks here: core checks the actor's role on every call.

export async function addFindingAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  const field = (name: string) => formData.get(name) ?? undefined;
  let id: string;
  try {
    ({ id } = await addFinding(actor, {
      incidentId: field("incidentId"),
      kind: field("kind"),
      statement: field("statement"),
      confidence: field("confidence"),
      evidence: field("evidence"),
    }));
  } catch (error) {
    return { ...toActionState(error), values: formValues(formData) };
  }
  refresh();
  return { ok: "Finding added.", id };
}

/** Saves the fields that changed (see changedFields). */
export async function updateFindingAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  const changes = changedFields(formData, [
    "kind",
    "statement",
    "confidence",
    "evidence",
  ]);
  if (Object.keys(changes).length === 0) return { ok: "No changes." };
  try {
    await updateFinding(actor, {
      findingId: formData.get("findingId"),
      ...changes,
    });
  } catch (error) {
    return { ...toActionState(error), values: formValues(formData) };
  }
  refresh();
  return { ok: "Saved." };
}

export async function deleteFindingAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await deleteFinding(actor, { findingId: formData.get("findingId") });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  return {};
}
