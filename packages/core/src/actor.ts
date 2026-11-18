import type { MemberRole } from "@incidex/shared";
import { Forbidden } from "./errors";

/**
 * Who is acting, in which workspace, with which role. Built per request from the session
 * (humans) or, from phase 3, an agent token. The role is read from the database each time,
 * never cached, so a demotion takes effect on the next request.
 */
export interface Actor {
  type: "human" | "agent";
  id: string;
  workspaceId: string;
  role: MemberRole;
}

/** Role permissions, from docs/06-data-model.md §7.1. Step 1.5 adds incident actions. */
const PERMISSIONS = {
  "members.read": ["admin", "responder", "viewer"],
  "members.manage": ["admin"], // invite, revoke invites, change roles, remove members
  "workspace.leave": ["admin", "responder", "viewer"],
} as const satisfies Record<string, readonly MemberRole[]>;

export type Action = keyof typeof PERMISSIONS;

export function can(actor: Actor, action: Action): boolean {
  return (PERMISSIONS[action] as readonly MemberRole[]).includes(actor.role);
}

export function assertCan(actor: Actor, action: Action): void {
  if (!can(actor, action)) {
    throw new Forbidden(`Your role (${actor.role}) cannot do ${action}`);
  }
}
