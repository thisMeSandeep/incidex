import { createWorkspaceSchema } from "@incidex/shared";
import type { Actor } from "../actor";
import type { SessionUser } from "../auth";
import * as membersData from "../data/members";
import * as workspacesData from "../data/workspaces";
import { getDb } from "../db";
import { Conflict, NotFound } from "../errors";
import { parse } from "./validate";

/**
 * Creates a workspace and makes the user its first admin. User-level: there is no
 * workspace (and so no actor) yet. P1 shows one workspace per user, so a user who already
 * belongs to one cannot create another.
 */
export async function createWorkspace(user: SessionUser, input: unknown) {
  const values = parse(createWorkspaceSchema, input);
  const db = getDb();

  try {
    return await db.transaction(async (tx) => {
      const existing = await workspacesData.listWorkspacesOfUser(tx, user.id);
      if (existing.length > 0) {
        throw new Conflict(
          "ALREADY_IN_WORKSPACE",
          "You are already in a workspace.",
        );
      }
      const workspace = await workspacesData.insertWorkspace(tx, values);
      await membersData.insertMember(tx, {
        workspaceId: workspace.id,
        userId: user.id,
        role: "admin",
      });
      return { id: workspace.id, slug: workspace.slug, name: workspace.name };
    });
  } catch (error) {
    if (isUniqueViolation(error, "workspaces_slug_unique")) {
      throw new Conflict("SLUG_TAKEN", "That slug is taken. Choose another.");
    }
    throw error;
  }
}

/** The workspaces the user belongs to (P1: at most one). */
export function listMyWorkspaces(user: SessionUser) {
  return workspacesData.listWorkspacesOfUser(getDb(), user.id);
}

/**
 * Resolves `/w/<slug>` for a user into the workspace and the actor for this request. A user
 * who is not a member gets NotFound, the same as for a slug that does not exist, so the
 * response does not reveal which workspaces exist (CLAUDE.md rule 4).
 */
export async function getWorkspaceContext(user: SessionUser, slug: string) {
  const db = getDb();
  const workspace = await workspacesData.findWorkspaceBySlug(db, slug);
  if (!workspace) throw new NotFound("Workspace");
  const membership = await membersData.findMembership(
    db,
    workspace.id,
    user.id,
  );
  if (!membership) throw new NotFound("Workspace");

  const actor: Actor = {
    type: "human",
    id: user.id,
    workspaceId: workspace.id,
    role: membership.role,
  };
  return {
    workspace: {
      id: workspace.id,
      slug: workspace.slug,
      name: workspace.name,
      description: workspace.description,
    },
    actor,
  };
}

/** Postgres error 23505 on a named constraint. Drizzle wraps the pg error in `cause`. */
function isUniqueViolation(error: unknown, constraint: string): boolean {
  const pg = (error as { cause?: { code?: string; constraint?: string } })
    .cause;
  return pg?.code === "23505" && pg.constraint === constraint;
}
