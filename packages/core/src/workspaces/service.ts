import { createWorkspaceSchema } from "@incidex/shared";
import type { Actor } from "../actor";
import type { SessionUser } from "../auth";
import { getDb } from "../db";
import { Conflict, NotFound } from "../errors";
import * as membersData from "../members/data";
import { parse } from "../validate";
import * as workspacesData from "./data";

/**
 * Creates a workspace and makes the user its first admin. User-level: there is no
 * workspace (and so no actor) yet. A user can be in any number of workspaces.
 */
export async function createWorkspace(user: SessionUser, input: unknown) {
  const values = parse(createWorkspaceSchema, input);
  const db = getDb();

  try {
    return await db.transaction(async (tx) => {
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
      // Theirs, e.g. sent twice because the first answer was lost: say so. About anyone else's,
      // only that it is taken.
      const mine = await workspacesData.listWorkspacesOfUser(db, user.id);
      const own = mine.find((w) => w.slug === values.slug);
      if (own) {
        throw new Conflict(
          "SLUG_YOURS",
          `You are already in a workspace at this URL: ${own.name}.`,
        );
      }
      throw new Conflict("SLUG_TAKEN", "That slug is taken. Choose another.");
    }
    throw error;
  }
}

/** The workspaces the user belongs to, by name. */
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
