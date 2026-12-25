"use server";

import {
  Conflict,
  createIncident,
  deleteIncident,
  NotFound,
  takeCommand,
  updateIncident,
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

// No permission checks here: core checks the actor's role on every call, so a viewer who
// posts these actions by hand gets the same Forbidden as the hidden buttons would.

export async function createIncidentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  let id: string;
  try {
    // A field missing from the request is undefined (so schema defaults apply), not null.
    const field = (name: string) => formData.get(name) ?? undefined;
    ({ id } = await createIncident(actor, {
      title: field("title"),
      description: field("description"),
      severity: field("severity"),
      // ISO, converted from the person's local time in the browser.
      startedAt: field("startedAt"),
    }));
  } catch (error) {
    return { ...toActionState(error), values: formValues(formData) };
  }
  // Outside try: redirect() works by throwing.
  refresh();
  redirect(`/w/${formData.get("slug")}/incidents/${id}`);
}

const EDITABLE = [
  "title",
  "description",
  "severity",
  "status",
  "commanderId",
] as const;

/** Saves the fields the form sent, and only those that changed (see changedFields). */
export async function updateIncidentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  const changes = changedFields(formData, EDITABLE);
  if (Object.keys(changes).length === 0) return { ok: "No changes." };

  try {
    await updateIncident(actor, {
      incidentId: formData.get("incidentId"),
      ...changes,
    });
  } catch (error) {
    // The incident changed since the page loaded (e.g. someone resolved it): reload the page
    // so it shows the current status and the moves allowed from it.
    if (error instanceof Conflict) refresh();
    return { ...toActionState(error), values: formValues(formData) };
  }
  refresh();
  return { ok: "Saved." };
}

/** Makes the person who pressed it the commander, unless someone else already is. */
export async function takeCommandAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await takeCommand(actor, { incidentId: formData.get("incidentId") });
  } catch (error) {
    // Someone was faster, or it was deleted: the page shows how things are now.
    if (error instanceof Conflict || error instanceof NotFound) refresh();
    return toActionState(error);
  }
  refresh();
  return { ok: "You are the commander." };
}

export async function deleteIncidentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await deleteIncident(actor, { incidentId: formData.get("incidentId") });
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  redirect(`/w/${formData.get("slug")}/incidents`);
}
