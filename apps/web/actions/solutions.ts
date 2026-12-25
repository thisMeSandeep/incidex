"use server";

import {
  deleteSolution,
  markSolutionUsed,
  recordSolution,
  unmarkSolutionUsed,
  updateSolution,
} from "@incidex/core";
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
  refresh();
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
  refresh();
  redirect(`/w/${formData.get("slug")}/solutions`);
}

/** "Used this fix" on a suggestion (step 5.5). Counted once per incident. */
export async function markSolutionUsedAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    const { alreadyMarked } = await markSolutionUsed(actor, {
      solutionId: formData.get("solutionId"),
      incidentId: formData.get("incidentId"),
    });
    return {
      ok: alreadyMarked ? "Already marked as used here." : "Marked as used.",
    };
  } catch (error) {
    return toActionState(error);
  }
}

/** Undoes "Used this fix" on this incident. */
export async function unmarkSolutionUsedAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await unmarkSolutionUsed(actor, {
      solutionId: formData.get("solutionId"),
      incidentId: formData.get("incidentId"),
    });
    return { ok: "No longer marked as used." };
  } catch (error) {
    return toActionState(error);
  }
}
