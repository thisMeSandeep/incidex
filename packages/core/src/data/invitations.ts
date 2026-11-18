import { type Executor, invitations, users, workspaces } from "@incidex/db";
import type { MemberRole } from "@incidex/shared";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";

const isOpen = and(
  isNull(invitations.acceptedAt),
  isNull(invitations.revokedAt),
);

export async function insertInvitation(
  db: Executor,
  values: {
    workspaceId: string;
    email: string;
    role: MemberRole;
    tokenHash: string;
    invitedByUserId: string;
    expiresAt: Date;
  },
) {
  const [row] = await db.insert(invitations).values(values).returning();
  if (!row) throw new Error("insert into invitations returned no row");
  return row;
}

/** Revokes the open invite to this address, if any (before sending a new one). */
export async function revokeOpenInvitationForEmail(
  db: Executor,
  workspaceId: string,
  email: string,
) {
  await db
    .update(invitations)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(invitations.workspaceId, workspaceId),
        eq(invitations.email, email),
        isOpen,
      ),
    );
}

/** Returns the id if an open invite was revoked, undefined if none matched. */
export async function revokeInvitation(
  db: Executor,
  workspaceId: string,
  invitationId: string,
) {
  const [row] = await db
    .update(invitations)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(invitations.workspaceId, workspaceId),
        eq(invitations.id, invitationId),
        isOpen,
      ),
    )
    .returning({ id: invitations.id });
  return row?.id;
}

/** Open, unexpired invites of a workspace, newest first, with the inviter's name. */
export function listPendingInvitations(db: Executor, workspaceId: string) {
  return db
    .select({
      id: invitations.id,
      email: invitations.email,
      role: invitations.role,
      expiresAt: invitations.expiresAt,
      invitedBy: users.name,
    })
    .from(invitations)
    .innerJoin(users, eq(users.id, invitations.invitedByUserId))
    .where(
      and(
        eq(invitations.workspaceId, workspaceId),
        isOpen,
        gt(invitations.expiresAt, sql`now()`),
      ),
    )
    .orderBy(desc(invitations.createdAt))
    .then((rows) => rows.map((r) => ({ ...r, role: r.role as MemberRole })));
}

const withWorkspace = {
  id: invitations.id,
  workspaceId: invitations.workspaceId,
  email: invitations.email,
  role: invitations.role,
  expiresAt: invitations.expiresAt,
  acceptedAt: invitations.acceptedAt,
  revokedAt: invitations.revokedAt,
  workspaceName: workspaces.name,
  workspaceSlug: workspaces.slug,
  invitedBy: users.name,
};

/** User-level lookup by the hashed link token (the token is the key, not a workspace). */
export async function findInvitationByTokenHash(
  db: Executor,
  tokenHash: string,
) {
  const [row] = await db
    .select(withWorkspace)
    .from(invitations)
    .innerJoin(workspaces, eq(workspaces.id, invitations.workspaceId))
    .innerJoin(users, eq(users.id, invitations.invitedByUserId))
    .where(eq(invitations.tokenHash, tokenHash));
  return row ? { ...row, role: row.role as MemberRole } : undefined;
}

/**
 * User-level lookup by id, locking the invite row until the transaction ends, so two
 * accepts of the same invite run one after the other (single use).
 */
export async function lockInvitation(tx: Executor, invitationId: string) {
  const [row] = await tx
    .select({
      id: invitations.id,
      workspaceId: invitations.workspaceId,
      email: invitations.email,
      role: invitations.role,
      expiresAt: invitations.expiresAt,
      acceptedAt: invitations.acceptedAt,
      revokedAt: invitations.revokedAt,
    })
    .from(invitations)
    .where(eq(invitations.id, invitationId))
    .for("update");
  return row ? { ...row, role: row.role as MemberRole } : undefined;
}

export async function markInvitationAccepted(
  db: Executor,
  invitationId: string,
) {
  await db
    .update(invitations)
    .set({ acceptedAt: new Date() })
    .where(eq(invitations.id, invitationId));
}

/** User-level lookup: open, unexpired invites addressed to an email, for onboarding. */
export function listOpenInvitationsForEmail(db: Executor, email: string) {
  return db
    .select(withWorkspace)
    .from(invitations)
    .innerJoin(workspaces, eq(workspaces.id, invitations.workspaceId))
    .innerJoin(users, eq(users.id, invitations.invitedByUserId))
    .where(
      and(
        eq(invitations.email, email),
        isOpen,
        gt(invitations.expiresAt, sql`now()`),
      ),
    )
    .orderBy(desc(invitations.createdAt))
    .then((rows) => rows.map((r) => ({ ...r, role: r.role as MemberRole })));
}
