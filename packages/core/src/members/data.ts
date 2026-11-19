import { type Executor, members, users } from "@incidex/db";
import type { MemberRole } from "@incidex/shared";
import { and, asc, eq, sql } from "drizzle-orm";

/** docs/06-data-model.md §5, query 1: one user's role in one workspace. */
export async function findMembership(
  db: Executor,
  workspaceId: string,
  userId: string,
) {
  const [row] = await db
    .select({ userId: members.userId, role: members.role })
    .from(members)
    .where(
      and(eq(members.workspaceId, workspaceId), eq(members.userId, userId)),
    );
  return row ? { ...row, role: row.role as MemberRole } : undefined;
}

/**
 * Like findMembership, but holds a share lock on the member row until the transaction ends.
 * Removing the member or changing their role waits until then, so a check like "the new
 * commander is a responder" stays true until the assignment commits.
 */
export async function findMembershipForShare(
  tx: Executor,
  workspaceId: string,
  userId: string,
) {
  const [row] = await tx
    .select({ role: members.role })
    .from(members)
    .where(
      and(eq(members.workspaceId, workspaceId), eq(members.userId, userId)),
    )
    .for("share");
  return row ? { role: row.role as MemberRole } : undefined;
}

export function listMembers(db: Executor, workspaceId: string) {
  return (
    db
      .select({
        userId: members.userId,
        role: members.role,
        name: users.name,
        email: users.email,
        joinedAt: members.createdAt,
      })
      .from(members)
      .innerJoin(users, eq(users.id, members.userId))
      .where(eq(members.workspaceId, workspaceId))
      // admin, responder, viewer; then by name
      .orderBy(
        sql`array_position(array['admin','responder','viewer'], ${members.role})`,
        asc(users.name),
      )
      .then((rows) => rows.map((r) => ({ ...r, role: r.role as MemberRole })))
  );
}

/** True if the user (by email) is already a member of the workspace. */
export async function isEmailMember(
  db: Executor,
  workspaceId: string,
  email: string,
) {
  const [row] = await db
    .select({ userId: members.userId })
    .from(members)
    .innerJoin(users, eq(users.id, members.userId))
    .where(
      and(
        eq(members.workspaceId, workspaceId),
        eq(sql`lower(${users.email})`, email),
      ),
    );
  return row !== undefined;
}

/**
 * Locks the workspace's admin rows until the transaction ends and returns their user ids.
 * A second transaction doing the same waits here, then sees the first one's result. This is
 * what makes the last-admin check safe (docs/06-data-model.md §7.2). Call it inside a
 * transaction, before reading or changing any membership.
 */
export async function lockAdmins(tx: Executor, workspaceId: string) {
  const rows = await tx
    .select({ userId: members.userId })
    .from(members)
    .where(and(eq(members.workspaceId, workspaceId), eq(members.role, "admin")))
    .for("update");
  return rows.map((r) => r.userId);
}

export async function insertMember(
  db: Executor,
  values: { workspaceId: string; userId: string; role: MemberRole },
) {
  await db.insert(members).values(values);
}

export async function updateMemberRole(
  db: Executor,
  workspaceId: string,
  userId: string,
  role: MemberRole,
) {
  await db
    .update(members)
    .set({ role })
    .where(
      and(eq(members.workspaceId, workspaceId), eq(members.userId, userId)),
    );
}

export async function deleteMember(
  db: Executor,
  workspaceId: string,
  userId: string,
) {
  await db
    .delete(members)
    .where(
      and(eq(members.workspaceId, workspaceId), eq(members.userId, userId)),
    );
}
