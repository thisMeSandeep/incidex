import type { MemberRole } from "@incidex/shared";
import { Forbidden } from "./errors";

/**
 * Who is acting, in which workspace, with which role. Built per request from the session
 * (humans) or an agent token. The role is read from the database each time,
 * never cached, so a demotion takes effect on the next request.
 *
 * For a human, `id` is a users.id and `role` their member role. For an agent, `id` is an
 * agents.id; agents are not members, so `role` comes from the token's scope (`read` → viewer,
 * `read_write` → responder), which lets `can()` treat both alike.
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

/** The last-editor columns for a row this actor edits (`*_one_editor`). */
export function editorColumns(actor: Actor) {
  return actor.type === "human"
    ? { updatedByUserId: actor.id, updatedByAgentId: null }
    : { updatedByUserId: null, updatedByAgentId: actor.id };
}

export type EditorColumns = ReturnType<typeof editorColumns>;

// --- Rules for agents that the role matrix cannot express (docs/06-data-model.md §7.2) ----

/**
 * Agents never delete (02-features.md, P2). People can, so a wrong agent entry can still be
 * removed by a responder.
 */
export function assertMayDelete(actor: Actor, what: string): void {
  if (actor.type === "agent") {
    throw new Forbidden(
      `Agents can't delete ${what}. Edit your own entry instead, or ask a person to delete it.`,
    );
  }
}

/**
 * An agent edits only what it wrote. Changing a person's (or another agent's) text needs a
 * human decision, which the approval queue brings in step 7.1. People may edit any row.
 */
export function assertMayEdit(
  actor: Actor,
  row: { createdByAgentId: string | null },
  what: string,
): void {
  if (actor.type === "agent" && row.createdByAgentId !== actor.id) {
    throw new Forbidden(
      `An agent can only edit ${what} it wrote. Add a new one instead.`,
    );
  }
}

/** Role permissions, from docs/06-data-model.md §7.1. Every cell is tested in actor.test.ts. */
const PERMISSIONS = {
  "incidents.read": ["admin", "responder", "viewer"],
  // Create; edit title, description, severity, status.
  "incidents.write": ["admin", "responder"],
  // Assign or take the commander role.
  "incidents.command": ["admin", "responder"],
  // With everything on it, for good. No agent token acts as an admin.
  "incidents.delete": ["admin"],
  // Create, edit, complete, delete action items (reading them is incidents.read).
  "actionItems.write": ["admin", "responder"],
  // Add, edit, delete timeline events and findings (reading them is incidents.read). Agents
  // have extra limits on top (assertMayEdit, assertMayDelete).
  "timelineEvents.write": ["admin", "responder"],
  "findings.write": ["admin", "responder"],
  // Record, edit and delete solutions (step 5.1); reading them is incidents.read. Agents only
  // record, on an incident, and edit their own (assertMayEdit); they never delete.
  "solutions.write": ["admin", "responder"],
  // Create agents; create, list and revoke their tokens. People only (PEOPLE_ONLY), and no
  // token can do more than a responder, so a responder gains nothing by making one.
  "agents.manage": ["admin", "responder"],
  // Read what agents called, with which arguments (step 7.2). People only.
  "audit.read": ["admin", "responder"],
  "members.read": ["admin", "responder", "viewer"],
  "members.manage": ["admin"], // invite, revoke invites, change roles, remove members
  "workspace.leave": ["admin", "responder", "viewer"],
} as const satisfies Record<string, readonly MemberRole[]>;

export type Action = keyof typeof PERMISSIONS;

/**
 * What no agent may do, although its role could: a read_write token acts as a responder, and an
 * agent that made tokens could keep its access after its own was revoked. The audit log holds
 * other agents' input, and is there to watch agents.
 */
const PEOPLE_ONLY: readonly Action[] = ["agents.manage", "audit.read"];

export function can(actor: Actor, action: Action): boolean {
  if (actor.type === "agent" && PEOPLE_ONLY.includes(action)) return false;
  return (PERMISSIONS[action] as readonly MemberRole[]).includes(actor.role);
}

export function assertCan(actor: Actor, action: Action): void {
  if (can(actor, action)) return;
  if (actor.type === "agent" && action.endsWith(".write")) {
    throw new Forbidden(
      "This agent token is read-only (scope read), so it can't write. Ask an admin or a responder of the workspace for a token with scope read_write.",
    );
  }
  throw new Forbidden(
    actor.type === "agent"
      ? `Agents can't do this (${action}). Ask a person.`
      : `Your role (${actor.role}) cannot do ${action}`,
  );
}
