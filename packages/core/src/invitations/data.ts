import { type Executor, invitations, users, workspaces } from "@incidex/db";
import type { MemberRole } from "@incidex/shared";
import {
  and,
  desc,
  eq,
  gt,
  isNotNull,
  isNull,
  notExists,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

const isOpen = and(
  isNull(invitations.acceptedAt),
  isNull(invitations.revokedAt),
);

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

/**
 * Revokes the open invite to this address, if any (before sending a new one). Returns its id,
 * so the new invite can be undone and this one restored if the new email cannot be sent.
 */
export async function revokeOpenInvitationForEmail(
  db: Executor,
  workspaceId: string,
  email: string,
) {
  const [row] = await db
    .update(invitations)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(invitations.workspaceId, workspaceId),
        eq(invitations.email, email),
        isOpen,
      ),
    )
    .returning({ id: invitations.id });
  return row?.id;
}

/**
 * Re-opens a revoked invite, unless another invite to the same address is open by now (the
 * unique index allows one). Returns the id if it was restored.
 */
export async function restoreInvitation(
  db: Executor,
  workspaceId: string,
  invitationId: string,
) {
  const other = alias(invitations, "other");
  const [row] = await db
    .update(invitations)
    .set({ revokedAt: null })
    .where(
      and(
        eq(invitations.workspaceId, workspaceId),
        eq(invitations.id, invitationId),
        isNull(invitations.acceptedAt),
        isNotNull(invitations.revokedAt),
        notExists(
          db
            .select({ id: other.id })
            .from(other)
            .where(
              and(
                eq(other.workspaceId, invitations.workspaceId),
                eq(other.email, invitations.email),
                isNull(other.acceptedAt),
                isNull(other.revokedAt),
              ),
            ),
        ),
      ),
    )
    .returning({ id: invitations.id });
  return row?.id;
}

/** One invite of a workspace with what its email needs, including the current token hash. */
export async function findInvitation(
  db: Executor,
  workspaceId: string,
  invitationId: string,
) {
  const [row] = await db
    .select({ ...withWorkspace, tokenHash: invitations.tokenHash })
    .from(invitations)
    .innerJoin(workspaces, eq(workspaces.id, invitations.workspaceId))
    .innerJoin(users, eq(users.id, invitations.invitedByUserId))
    .where(
      and(
        eq(invitations.workspaceId, workspaceId),
        eq(invitations.id, invitationId),
      ),
    );
  return row ? { ...row, role: row.role as MemberRole } : undefined;
}

/**
 * Swaps an open invite's token and expiry, only if its token is still `currentTokenHash`
 * (compare-and-set: no lock is held while the email is sent). Returns the id if it matched.
 * Used to resend with a new link, and to put the old link back if that email fails.
 */
export async function replaceInvitationToken(
  db: Executor,
  workspaceId: string,
  invitationId: string,
  currentTokenHash: string,
  next: { tokenHash: string; expiresAt: Date },
) {
  const [row] = await db
    .update(invitations)
    .set(next)
    .where(
      and(
        eq(invitations.workspaceId, workspaceId),
        eq(invitations.id, invitationId),
        eq(invitations.tokenHash, currentTokenHash),
        isOpen,
      ),
    )
    .returning({ id: invitations.id });
  return row?.id;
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

/**
 * Open invites of a workspace, newest first, with the inviter's name. Expired ones are
 * included, so an admin can resend them.
 */
export function listOpenInvitations(db: Executor, workspaceId: string) {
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
    .where(and(eq(invitations.workspaceId, workspaceId), isOpen))
    .orderBy(desc(invitations.createdAt))
    .then((rows) => rows.map((r) => ({ ...r, role: r.role as MemberRole })));
}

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
