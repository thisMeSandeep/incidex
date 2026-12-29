"use server";

import { Conflict, decideApproval, NotFound } from "@incidex/core";
import { refresh } from "next/cache";
import { type ActionState, toActionState } from "@/lib/action-state";
import { requireActorFromForm } from "@/lib/session";

/** Approves or rejects what an agent asked for (step 7.1). Approving also does it. */
export async function decideApprovalAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await decideApproval(actor, {
      approvalId: formData.get("approvalId"),
      decision: formData.get("decision"),
      note: formData.get("note") ?? undefined,
    });
  } catch (error) {
    // Someone was faster, or the incident is gone: the page shows how things are now.
    if (error instanceof Conflict || error instanceof NotFound) refresh();
    return toActionState(error);
  }
  refresh();
  return { ok: "Saved." };
}
