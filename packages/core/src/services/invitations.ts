import { createHash, randomBytes } from "node:crypto";
import { invitationIdSchema, inviteMemberSchema } from "@incidex/shared";
import { createElement } from "react";
import { type Actor, assertCan } from "../actor";
import type { SessionUser } from "../auth";
import * as invitationsData from "../data/invitations";
import * as membersData from "../data/members";
import * as workspacesData from "../data/workspaces";
import { getDb } from "../db";
import { sendEmail } from "../email/mailer";
import { InviteEmail } from "../email/templates";
import { authEnv } from "../env";
import { Conflict, Forbidden, NotFound } from "../errors";
import { parse } from "./validate";

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** The database stores only this hash; the token itself lives only in the email link. */
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Invites an email address with a role and emails the link. A new invite to the same
 * address replaces the open one. The email is sent after the transaction commits, so a
 * rolled-back invite never produces an email.
 */
export async function inviteMember(actor: Actor, input: unknown) {
  const { email, role } = parse(inviteMemberSchema, input);
  assertCan(actor, "members.manage");

  // 32 random bytes: not guessable, and URL-safe in base64url.
  const token = randomBytes(32).toString("base64url");

  const { invitation, inviterName, workspaceName } = await getDb().transaction(
    async (tx) => {
      if (await membersData.isEmailMember(tx, actor.workspaceId, email)) {
        throw new Conflict("ALREADY_MEMBER", `${email} is already a member.`);
      }
      await invitationsData.revokeOpenInvitationForEmail(
        tx,
        actor.workspaceId,
        email,
      );
      const invitation = await invitationsData.insertInvitation(tx, {
        workspaceId: actor.workspaceId,
        email,
        role,
        tokenHash: hashToken(token),
        invitedByUserId: actor.id,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      });
      const preview = await invitationsData.findInvitationByTokenHash(
        tx,
        hashToken(token),
      );
      return {
        invitation,
        inviterName: preview?.invitedBy ?? "A teammate",
        workspaceName: preview?.workspaceName ?? "a workspace",
      };
    },
  );

  const url = `${authEnv().BETTER_AUTH_URL}/invite/${token}`;
  await sendEmail({
    to: email,
    subject: `${inviterName} invited you to ${workspaceName} on Incidex`,
    react: createElement(InviteEmail, {
      inviterName,
      workspaceName,
      role,
      url,
    }),
  });

  return { id: invitation.id, email, role };
}

export async function listPendingInvitations(actor: Actor) {
  assertCan(actor, "members.manage");
  return invitationsData.listPendingInvitations(getDb(), actor.workspaceId);
}

export async function revokeInvitation(actor: Actor, input: unknown) {
  const { invitationId } = parse(invitationIdSchema, input);
  assertCan(actor, "members.manage");
  const revoked = await invitationsData.revokeInvitation(
    getDb(),
    actor.workspaceId,
    invitationId,
  );
  if (!revoked) throw new NotFound("Invitation");
}

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

/**
 * What the invite link shows, to anyone holding the token (they may not have an account
 * yet). Reveals only what the email already said.
 */
export async function getInvitationPreview(token: string) {
  const row = await invitationsData.findInvitationByTokenHash(
    getDb(),
    hashToken(token),
  );
  if (!row) throw new NotFound("Invitation");
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    workspaceName: row.workspaceName,
    invitedBy: row.invitedBy,
    status: statusOf(row),
  };
}

/** Open invites addressed to the user's (verified) email, shown after sign-up. */
export async function listMyInvitations(user: SessionUser) {
  if (!user.emailVerified) return [];
  const rows = await invitationsData.listOpenInvitationsForEmail(
    getDb(),
    user.email.toLowerCase(),
  );
  return rows.map((r) => ({
    id: r.id,
    role: r.role,
    workspaceName: r.workspaceName,
    invitedBy: r.invitedBy,
  }));
}

/**
 * Accepts an invite: the user joins the workspace with the invited role. User-level (no
 * workspace yet). Only the invited, verified address can accept, once, before expiry.
 */
export async function acceptInvitation(user: SessionUser, input: unknown) {
  const { invitationId } = parse(invitationIdSchema, input);
  if (!user.emailVerified) {
    throw new Forbidden(
      "Confirm your email address before accepting an invite.",
    );
  }

  return getDb().transaction(async (tx) => {
    // Locked: a second accept of the same invite waits, then sees accepted_at set.
    const invitation = await invitationsData.lockInvitation(tx, invitationId);
    if (!invitation) throw new NotFound("Invitation");
    if (invitation.email !== user.email.toLowerCase()) {
      // NotFound, not Forbidden: someone else's invite does not exist for this user.
      throw new NotFound("Invitation");
    }

    const status = statusOf(invitation);
    if (status !== "pending") {
      throw new Conflict(
        `INVITATION_${status.toUpperCase()}`,
        status === "expired"
          ? "This invite has expired. Ask an admin for a new one."
          : `This invite has already been ${status}. Ask an admin for a new one if you need it.`,
      );
    }

    const mine = await workspacesData.listWorkspacesOfUser(tx, user.id);
    if (mine.length > 0) {
      throw new Conflict(
        "ALREADY_IN_WORKSPACE",
        "You are already in a workspace. Leave it before joining another.",
      );
    }

    await membersData.insertMember(tx, {
      workspaceId: invitation.workspaceId,
      userId: user.id,
      role: invitation.role,
    });
    await invitationsData.markInvitationAccepted(tx, invitation.id);

    const workspace = await workspacesData.listWorkspacesOfUser(tx, user.id);
    return { slug: workspace[0]?.slug ?? "" };
  });
}

function statusOf(row: {
  acceptedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date;
}): InvitationStatus {
  if (row.acceptedAt) return "accepted";
  if (row.revokedAt) return "revoked";
  if (row.expiresAt.getTime() <= Date.now()) return "expired";
  return "pending";
}
