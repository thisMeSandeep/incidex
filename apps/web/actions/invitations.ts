"use server";

import {
  acceptInvitation,
  inviteMember,
  resendInvitation,
  revokeInvitation,
} from "@incidex/core";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import {
  type ActionState,
  formValues,
  toActionState,
} from "@/lib/action-state";
import { requireActorFromForm, requireUser } from "@/lib/session";

export async function inviteMemberAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    const invite = await inviteMember(actor, {
      email: formData.get("email"),
      role: formData.get("role"),
    });
    refresh();
    return { ok: `Invite sent to ${invite.email}.` };
  } catch (error) {
    return { ...toActionState(error), values: formValues(formData) };
  }
}

export async function resendInvitationAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    const invite = await resendInvitation(actor, {
      invitationId: formData.get("invitationId"),
    });
    refresh();
    return { ok: `Sent a new link to ${invite.email}.` };
  } catch (error) {
    return toActionState(error);
  }
}

export async function revokeInvitationAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await revokeInvitation(actor, {
      invitationId: formData.get("invitationId"),
    });
    refresh();
    return {};
  } catch (error) {
    return toActionState(error);
  }
}

/** User-level: the person joining has no workspace (and so no actor) yet. */
export async function acceptInvitationAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  let slug: string;
  try {
    ({ slug } = await acceptInvitation(user, {
      invitationId: formData.get("invitationId"),
    }));
  } catch (error) {
    return toActionState(error);
  }
  refresh();
  redirect(`/w/${slug}`);
}
