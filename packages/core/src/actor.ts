import type { MemberRole } from "@incidex/shared";
import { Forbidden } from "./errors";

/**
 * Who is acting, in which workspace, with which role. Built per request from the session
 * (humans) or, from phase 3, an agent token. The role is read from the database each time,
 * never cached, so a demotion takes effect on the next request.
 *
 * For a human, `id` is a users.id and `role` their member role. For an agent, `id` is an
 * agents.id; agents are not members, so from step 3.2 `role` comes from the token's scope
 * (`read` → viewer, `read_write` → responder), which lets `can()` treat both alike.
 */
export interface Actor {
  type: "human" | "agent";
  id: string;
  workspaceId: string;
  role: MemberRole;
}

/**
 * The author columns for a row this actor writes. Exactly one is set, which is what the
 * `*_one_author` CHECKs require (docs/06-data-model.md §4.5).
 */
export function authorColumns(actor: Actor) {
  return actor.type === "human"
    ? { createdByUserId: actor.id, createdByAgentId: null }
    : { createdByUserId: null, createdByAgentId: actor.id };
}

export type AuthorColumns = ReturnType<typeof authorColumns>;

/** Role permissions, from docs/06-data-model.md §7.1. Every cell is tested in actor.test.ts. */
const PERMISSIONS = {
  "incidents.read": ["admin", "responder", "viewer"],
  // Create; edit title, description, severity, status.
  "incidents.write": ["admin", "responder"],
  // Assign or take the commander role.
  "incidents.command": ["admin", "responder"],
  // Create, edit, complete, delete action items (reading them is incidents.read).
  "actionItems.write": ["admin", "responder"],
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
