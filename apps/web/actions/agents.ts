"use server";

import {
  createAgent,
  createAgentToken,
  disableAgent,
  enableAgent,
  revokeAgentToken,
} from "@incidex/core";
import { refresh } from "next/cache";
import {
  type ActionState,
  type AgentTokenState,
  formValues,
  toActionState,
} from "@/lib/action-state";
import { requireActorFromForm } from "@/lib/session";

export async function createAgentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    const { name } = await createAgent(actor, { name: formData.get("name") });
    refresh();
    return { ok: `${name} is added. Create a token, so that it can connect.` };
  } catch (error) {
    return { ...toActionState(error), values: formValues(formData) };
  }
}

export async function createAgentTokenAction(
  _state: AgentTokenState,
  formData: FormData,
): Promise<AgentTokenState> {
  const actor = await requireActorFromForm(formData);
  try {
    const { id, token, scope, expiresAt } = await createAgentToken(actor, {
      agentId: formData.get("agentId"),
      scope: formData.get("scope"),
      label: formData.get("label"),
      expiresInDays: formData.get("expiresInDays"),
    });
    refresh();
    return { created: { id, token, scope, expiresAt } };
  } catch (error) {
    return { ...toActionState(error), values: formValues(formData) };
  }
}

export async function disableAgentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await disableAgent(actor, { agentId: formData.get("agentId") });
    refresh();
    return {};
  } catch (error) {
    return toActionState(error);
  }
}

export async function enableAgentAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await enableAgent(actor, { agentId: formData.get("agentId") });
    refresh();
    return {};
  } catch (error) {
    return toActionState(error);
  }
}

export async function revokeAgentTokenAction(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const actor = await requireActorFromForm(formData);
  try {
    await revokeAgentToken(actor, { tokenId: formData.get("tokenId") });
    refresh();
    return {};
  } catch (error) {
    return toActionState(error);
  }
}
