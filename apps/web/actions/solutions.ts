"use server";

import { deleteSolution, recordSolution, updateSolution } from "@incidex/core";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import {
  type ActionState,
  changedFields,
  formValues,
  toActionState,
} from "@/lib/action-state";
import { requireActorFromForm } from "@/lib/session";

// No permission checks here: core checks the actor's role on every call.

const FIELDS = [
  "incidentId",
  "title",
  "symptoms",
  "rootCause",
  "fix",
  "link",
  // "pool, postgres": core splits, lower-cases and checks them.
  "tags",
] as const;

export async function recordSolutionAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  let id: string;
  try {
    const input: Record<string, FormDataEntryValue | undefined> = {};
    for (const name of FIELDS) input[name] = formData.get(name) ?? undefined;
    ({ id } = await recordSolution(actor, input));
  } catch (error) {
    return { ...toActionState(error), values: formValues(formData) };
  }
  // Outside try: redirect() works by throwing.
  redirect(`/w/${formData.get("slug")}/solutions/${id}`);
}

/** Saves the fields that changed (see changedFields). */
export async function updateSolutionAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  const changes = changedFields(formData, FIELDS);
  if (Object.keys(changes).length === 0) return { ok: "No changes." };
  try {
    await updateSolution(actor, {
      solutionId: formData.get("solutionId"),
      ...changes,
    });
  } catch (error) {
    return { ...toActionState(error), values: formValues(formData) };
  }
  refresh();
  return { ok: "Saved." };
}

export async function deleteSolutionAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await deleteSolution(actor, { solutionId: formData.get("solutionId") });
  } catch (error) {
    return toActionState(error);
  }
  redirect(`/w/${formData.get("slug")}/solutions`);
}
