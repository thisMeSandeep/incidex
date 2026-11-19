"use server";

import { createIncident, updateIncident } from "@incidex/core";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import {
  type ActionState,
  formValues,
  sameText,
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
  redirect(`/w/${formData.get("slug")}/incidents/${id}`);
}

const EDITABLE = [
  "title",
  "description",
  "severity",
  "status",
  "commanderId",
] as const;

/**
 * Saves the fields the form sent, and only those that changed: a form that also carries
 * `original_<field>` (the value it loaded) skips the field when it is unchanged. Otherwise
 * saving a title would also write back a description someone else edited since the page
 * loaded.
 */
export async function updateIncidentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  const changes: Record<string, FormDataEntryValue> = {};
  for (const field of EDITABLE) {
    const value = formData.get(field);
    if (value === null) continue;
    const original = formData.get(`original_${field}`);
    if (original !== null && sameText(original, value)) continue;
    changes[field] = value;
  }
  if (Object.keys(changes).length === 0) return { ok: "No changes." };

  try {
    await updateIncident(actor, {
      incidentId: formData.get("incidentId"),
      ...changes,
    });
  } catch (error) {
    return { ...toActionState(error), values: formValues(formData) };
  }
  refresh();
  return { ok: "Saved." };
}
