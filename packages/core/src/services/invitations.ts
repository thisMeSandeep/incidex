import { createHash, randomBytes } from "node:crypto";
import { invitationIdSchema, inviteMemberSchema } from "@incidex/shared";
import { createElement } from "react";
import { type Actor, assertCan } from "../actor";
import type { SessionUser } from "../auth";
import * as invitationsData from "../data/invitations";
import * as membersData from "../data/members";
import * as workspacesData from "../data/workspaces";
import { getDb } from "../db";
import { EmailNotSent, sendEmail } from "../email/mailer";
import { InviteEmail } from "../email/templates";
import { authEnv } from "../env";
import { Conflict, Forbidden, NotFound, Unavailable } from "../errors";
import { parse } from "./validate";

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** The database stores only this hash; the token itself lives only in the email link. */
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** A new random link token. 32 bytes: not guessable, and URL-safe in base64url. */
function newToken(): string {
  return randomBytes(32).toString("base64url");
}

function sendInviteEmail(invite: {
  email: string;
  role: string;
  token: string;
  inviterName: string;
  workspaceName: string;
}) {
  const { email, role, token, inviterName, workspaceName } = invite;
  return sendEmail({
    to: email,
    subject: `${inviterName} invited you to ${workspaceName} on Incidex`,
    kind: "invite",
    react: createElement(InviteEmail, {
      inviterName,
      workspaceName,
      role,
      url: `${authEnv().BETTER_AUTH_URL}/invite/${token}`,
    }),
  });
}

/**
 * Invites an email address with a role and emails the link. A new invite to the same
 * address replaces the open one.
 *
 * The email is sent after the transaction commits, so a rolled-back invite never produces an
 * email (and no transaction stays open while Resend is slow). If the email cannot be sent,
 * the invite is undone and the one it replaced is restored, so the admin's view matches what
 * the invitee received, and an earlier link that may be sitting in their inbox keeps working.
 */
export async function inviteMember(actor: Actor, input: unknown) {
  const { email, role } = parse(inviteMemberSchema, input);
  assertCan(actor, "members.manage");

  const token = newToken();

  const { invitation, replacedId, inviterName, workspaceName } =
    await getDb().transaction(async (tx) => {
      if (await membersData.isEmailMember(tx, actor.workspaceId, email)) {
        throw new Conflict("ALREADY_MEMBER", `${email} is already a member.`);
      }
      const replacedId = await invitationsData.revokeOpenInvitationForEmail(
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
        replacedId,
        inviterName: preview?.invitedBy ?? "A teammate",
        workspaceName: preview?.workspaceName ?? "a workspace",
      };
    });

  try {
    await sendInviteEmail({ email, role, token, inviterName, workspaceName });
  } catch (error) {
    // Compensate: the commit already happened, so undo it with a second write.
    await getDb().transaction(async (tx) => {
      await invitationsData.revokeInvitation(
        tx,
        actor.workspaceId,
        invitation.id,
      );
      if (replacedId) {
        await invitationsData.restoreInvitation(
          tx,
          actor.workspaceId,
          replacedId,
        );
      }
    });
    if (error instanceof EmailNotSent) {
      throw new Unavailable(
        `We couldn't send the invite email to ${email}, so no invite was created. Try again in a few minutes.`,
      );
    }
    throw error;
  }

  return { id: invitation.id, email, role };
}

/**
 * Emails an open invite again with a new link and a fresh 7-day expiry (also for expired
 * invites). The old link stops working: only the token's hash is stored, so the old link
 * cannot be sent again. If the email cannot be sent, the old link is put back.
 */
export async function resendInvitation(actor: Actor, input: unknown) {
  const { invitationId } = parse(invitationIdSchema, input);
  assertCan(actor, "members.manage");

  const db = getDb();
  const invite = await invitationsData.findInvitation(
    db,
    actor.workspaceId,
    invitationId,
  );
  if (!invite) throw new NotFound("Invitation");
  const status = statusOf(invite);
  if (status === "accepted" || status === "revoked") {
    throw new Conflict(
      `INVITATION_${status.toUpperCase()}`,
      `This invite has already been ${status}.`,
    );
  }

  const token = newToken();
  const swapped = await invitationsData.replaceInvitationToken(
    db,
    actor.workspaceId,
    invite.id,
    invite.tokenHash,
    {
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    },
  );
  if (!swapped) {
    throw new Conflict(
      "INVITATION_CHANGED",
      "This invite changed while you were resending it. Refresh the page and try again.",
    );
  }

  try {
    await sendInviteEmail({
      email: invite.email,
      role: invite.role,
      token,
      inviterName: invite.invitedBy,
      workspaceName: invite.workspaceName,
    });
  } catch (error) {
    await invitationsData.replaceInvitationToken(
      db,
      actor.workspaceId,
      invite.id,
      hashToken(token),
      { tokenHash: invite.tokenHash, expiresAt: invite.expiresAt },
    );
    if (error instanceof EmailNotSent) {
      throw new Unavailable(
        `We couldn't send the email to ${invite.email}. Nothing was changed; try again in a few minutes.`,
      );
    }
    throw error;
  }

  return { id: invite.id, email: invite.email };
}

/** Open invites (pending and expired), for the admin's list. */
export async function listPendingInvitations(actor: Actor) {
  assertCan(actor, "members.manage");
  const rows = await invitationsData.listOpenInvitations(
    getDb(),
    actor.workspaceId,
  );
  const now = Date.now();
  return rows.map((r) => ({ ...r, expired: r.expiresAt.getTime() <= now }));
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
