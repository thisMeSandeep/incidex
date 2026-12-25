"use server";

import { createWorkspace } from "@incidex/core";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { type ActionState, toActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/session";

export async function createWorkspaceAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  let slug: string;
  try {
    ({ slug } = await createWorkspace(user, Object.fromEntries(formData)));
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  redirect(`/w/${slug}`);
}
