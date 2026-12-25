"use server";

import { changeMemberRole, leaveWorkspace, removeMember } from "@incidex/core";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { type ActionState, toActionState } from "@/lib/action-state";
import { requireActorFromForm } from "@/lib/session";

export async function changeMemberRoleAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await changeMemberRole(actor, {
      userId: formData.get("userId"),
      role: formData.get("role"),
    });
    refresh();
    return { ok: "Role updated." };
  } catch (error) {
    return toActionState(error);
  }
}

export async function removeMemberAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await removeMember(actor, { userId: formData.get("userId") });
    refresh();
    return {};
  } catch (error) {
    return toActionState(error);
  }
}

export async function leaveWorkspaceAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await leaveWorkspace(actor);
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  redirect("/home");
}
