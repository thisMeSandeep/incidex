import { invitations } from "@incidex/db";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { getDb } from "../src/db";
import { devOutbox, setEmailTransportForTests } from "../src/email/mailer";
import { Conflict, Forbidden, NotFound, Unavailable } from "../src/errors";
import {
  acceptInvitation,
  getInvitationPreview,
  inviteMember,
  listMyInvitations,
  listPendingInvitations,
  resendInvitation,
  revokeInvitation,
} from "../src/invitations/service";
import { changeMemberRole } from "../src/members/service";
import {
  getWorkspaceContext,
  listMyWorkspaces,
} from "../src/workspaces/service";
import {
  joinWorkspace,
  lastInviteToken,
  makeUser,
  makeWorkspace,
} from "./helpers";

describe("inviting and accepting", () => {
  it("emails a link; the invited user joins with the chosen role", async () => {
    const admin = await makeUser("Ana");
    const { actor, workspace } = await makeWorkspace(admin);
    const bo = await makeUser("Bo");

    await inviteMember(actor, {
      email: bo.email.toUpperCase(),
      role: "viewer",
    });

    const mail = devOutbox.at(-1);
    expect(mail?.to).toBe(bo.email);
    expect(mail?.text).toContain(workspace.name);
    const token = lastInviteToken(bo.email);

    const preview = await getInvitationPreview(token);
    expect(preview).toMatchObject({
      email: bo.email,
      role: "viewer",
      status: "pending",
    });

    const joined = await acceptInvitation(bo, { invitationId: preview.id });
    expect(joined.slug).toBe(workspace.slug);
    const ctx = await getWorkspaceContext(bo, workspace.slug);
    expect(ctx.actor.role).toBe("viewer");

    // Single use
    expect((await getInvitationPreview(token)).status).toBe("accepted");
  });

  it("someone with a workspace joins another, and is sent to the one they joined", async () => {
    const { actor, workspace } = await makeWorkspace(
      await makeUser("Abe"),
      "Zulu",
    );
    const bea = await makeUser("Bea");
    const { workspace: own } = await makeWorkspace(bea, "Alpha");
    const { id } = await inviteMember(actor, {
      email: bea.email,
      role: "viewer",
    });

    const joined = await acceptInvitation(bea, { invitationId: id });

    // Not the first of the list, which is her own.
    expect(joined.slug).toBe(workspace.slug);
    expect(await listMyWorkspaces(bea)).toEqual([
      expect.objectContaining({ slug: own.slug, role: "admin" }),
      expect.objectContaining({ slug: workspace.slug, role: "viewer" }),
    ]);
  });

  it("someone who is a member by then keeps their role, and the invite is used up", async () => {
    const { actor, workspace } = await makeWorkspace(await makeUser("Cal"));
    const dan = await makeUser("Dan");
    const { id } = await inviteMember(actor, {
      email: dan.email,
      role: "viewer",
    });
    await joinWorkspace(workspace, dan, "responder");

    const joined = await acceptInvitation(dan, { invitationId: id });

    expect(joined.slug).toBe(workspace.slug);
    const { actor: member } = await getWorkspaceContext(dan, workspace.slug);
    expect(member.role).toBe("responder");
    expect(await listMyInvitations(dan)).toEqual([]);
  });

  it("stores only a hash of the token", async () => {
    const admin = await makeUser("Cy");
    const { actor } = await makeWorkspace(admin);
    const guest = await makeUser("Dee");
    const { id } = await inviteMember(actor, {
      email: guest.email,
      role: "responder",
    });

    const token = lastInviteToken(guest.email);
    const [row] = await getDb()
      .select()
      .from(invitations)
      .where(eq(invitations.id, id));
    expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.tokenHash).not.toContain(token);
  });

  it("lets only the invited address accept (others get NotFound)", async () => {
    const admin = await makeUser("Eve");
    const { actor } = await makeWorkspace(admin);
    const invited = await makeUser("Fay");
    const other = await makeUser("Gus");
    const { id } = await inviteMember(actor, {
      email: invited.email,
      role: "viewer",
    });

    await expect(
      acceptInvitation(other, { invitationId: id }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  it("refuses an unconfirmed email address", async () => {
    const admin = await makeUser("Hal");
    const { actor } = await makeWorkspace(admin);
    const unverified = await makeUser("Ivy", { emailVerified: false });
    const { id } = await inviteMember(actor, {
      email: unverified.email,
      role: "viewer",
    });

    await expect(
      acceptInvitation(unverified, { invitationId: id }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(await listMyInvitations(unverified)).toEqual([]);
  });

  it("refuses an expired invite", async () => {
    const admin = await makeUser("Jo");
    const { actor } = await makeWorkspace(admin);
    const guest = await makeUser("Kai");
    const { id } = await inviteMember(actor, {
      email: guest.email,
      role: "viewer",
    });
    await getDb()
      .update(invitations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invitations.id, id));

    await expect(
      acceptInvitation(guest, { invitationId: id }),
    ).rejects.toMatchObject({
      reason: "INVITATION_EXPIRED",
    });
  });

  it("re-inviting replaces the open invite; a revoked invite cannot be accepted", async () => {
    const admin = await makeUser("Lu");
    const { actor } = await makeWorkspace(admin);
    const guest = await makeUser("Max");

    const first = await inviteMember(actor, {
      email: guest.email,
      role: "viewer",
    });
    const second = await inviteMember(actor, {
      email: guest.email,
      role: "responder",
    });
    const pending = await listPendingInvitations(actor);
    expect(pending.map((p) => p.id)).toEqual([second.id]);

    await expect(
      acceptInvitation(guest, { invitationId: first.id }),
    ).rejects.toMatchObject({ reason: "INVITATION_REVOKED" });

    await revokeInvitation(actor, { invitationId: second.id });
    expect(await listPendingInvitations(actor)).toEqual([]);
  });

  it("accepting twice at the same moment adds the member once", async () => {
    const admin = await makeUser("Ned");
    const { actor, workspace } = await makeWorkspace(admin);
    const guest = await makeUser("Ola");
    const { id } = await inviteMember(actor, {
      email: guest.email,
      role: "viewer",
    });

    const results = await Promise.allSettled([
      acceptInvitation(guest, { invitationId: id }),
      acceptInvitation(guest, { invitationId: id }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await getWorkspaceContext(guest, workspace.slug)).actor.role).toBe(
      "viewer",
    );
  });
});

describe("who may invite", () => {
  it("only admins can invite, list or revoke", async () => {
    const admin = await makeUser("Pat");
    const { actor, workspace } = await makeWorkspace(admin);
    const responder = await makeUser("Quinn");
    await inviteMember(actor, { email: responder.email, role: "responder" });
    await acceptInvitation(responder, {
      invitationId: (
        await getInvitationPreview(lastInviteToken(responder.email))
      ).id,
    });
    const { actor: responderActor } = await getWorkspaceContext(
      responder,
      workspace.slug,
    );

    await expect(
      inviteMember(responderActor, { email: "x@test.local", role: "viewer" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(listPendingInvitations(responderActor)).rejects.toBeInstanceOf(
      Forbidden,
    );
  });

  it("an admin cannot revoke another workspace's invite (NotFound)", async () => {
    const a = await makeWorkspace(await makeUser("Ray"));
    const b = await makeWorkspace(await makeUser("Sam"));
    const { id } = await inviteMember(a.actor, {
      email: "t@test.local",
      role: "viewer",
    });

    await expect(
      revokeInvitation(b.actor, { invitationId: id }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  it("refuses to invite someone who is already a member", async () => {
    const admin = await makeUser("Tia");
    const { actor } = await makeWorkspace(admin);
    await expect(
      inviteMember(actor, { email: admin.email, role: "viewer" }),
    ).rejects.toBeInstanceOf(Conflict);
  });

  it("a demoted admin loses invite rights on the next request", async () => {
    const ana = await makeUser("Uma");
    const { actor, workspace } = await makeWorkspace(ana);
    const bo = await makeUser("Vic");
    await inviteMember(actor, { email: bo.email, role: "admin" });
    await acceptInvitation(bo, {
      invitationId: (await getInvitationPreview(lastInviteToken(bo.email))).id,
    });

    await changeMemberRole(actor, { userId: bo.id, role: "viewer" });

    const fresh = await getWorkspaceContext(bo, workspace.slug);
    await expect(
      inviteMember(fresh.actor, { email: "w@test.local", role: "viewer" }),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});

/** Resend answering 503 to every attempt (retries included). */
function emailServiceDown() {
  setEmailTransportForTests(async () => ({
    ok: false,
    error: {
      name: "internal_server_error",
      statusCode: 503,
      message: "down",
    },
  }));
}

describe("when the invite email cannot be sent", () => {
  afterEach(() => setEmailTransportForTests());

  it("refuses with Unavailable and leaves no invite behind", async () => {
    const admin = await makeUser("Ola");
    const { actor } = await makeWorkspace(admin);
    emailServiceDown();

    await expect(
      inviteMember(actor, { email: "nobody@test.local", role: "viewer" }),
    ).rejects.toBeInstanceOf(Unavailable);

    expect(await listPendingInvitations(actor)).toEqual([]);
  });

  it("re-inviting during an outage keeps the earlier invite and its link working", async () => {
    const admin = await makeUser("Pia");
    const { actor } = await makeWorkspace(admin);
    const guest = await makeUser("Quin");
    const first = await inviteMember(actor, {
      email: guest.email,
      role: "viewer",
    });
    const firstToken = lastInviteToken(guest.email);

    emailServiceDown();
    await expect(
      inviteMember(actor, { email: guest.email, role: "admin" }),
    ).rejects.toBeInstanceOf(Unavailable);

    const pending = await listPendingInvitations(actor);
    expect(pending.map((p) => [p.id, p.role])).toEqual([[first.id, "viewer"]]);
    expect((await getInvitationPreview(firstToken)).status).toBe("pending");
  });
});

describe("resending an invite", () => {
  afterEach(() => setEmailTransportForTests());

  it("emails a new link with a fresh expiry; the old link stops working", async () => {
    const admin = await makeUser("Rae");
    const { actor } = await makeWorkspace(admin);
    const guest = await makeUser("Sol");
    const { id } = await inviteMember(actor, {
      email: guest.email,
      role: "responder",
    });
    const oldToken = lastInviteToken(guest.email);

    await resendInvitation(actor, { invitationId: id });

    const newToken = lastInviteToken(guest.email);
    expect(newToken).not.toBe(oldToken);
    await expect(getInvitationPreview(oldToken)).rejects.toBeInstanceOf(
      NotFound,
    );
    expect(await getInvitationPreview(newToken)).toMatchObject({
      id,
      role: "responder",
      status: "pending",
    });
  });

  it("revives an expired invite: it is listed as expired, and pending again after resending", async () => {
    const admin = await makeUser("Tia");
    const { actor } = await makeWorkspace(admin);
    const guest = await makeUser("Uma");
    const { id } = await inviteMember(actor, {
      email: guest.email,
      role: "viewer",
    });
    await getDb()
      .update(invitations)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(invitations.id, id));
    expect(await listPendingInvitations(actor)).toMatchObject([
      { id, expired: true },
    ]);

    await resendInvitation(actor, { invitationId: id });

    expect(await listPendingInvitations(actor)).toMatchObject([
      { id, expired: false },
    ]);
    const joined = await acceptInvitation(guest, { invitationId: id });
    expect(joined.slug).not.toBe("");
  });

  it("during an outage: Unavailable, and the old link still works", async () => {
    const admin = await makeUser("Vik");
    const { actor } = await makeWorkspace(admin);
    const guest = await makeUser("Wes");
    const { id } = await inviteMember(actor, {
      email: guest.email,
      role: "viewer",
    });
    const oldToken = lastInviteToken(guest.email);

    emailServiceDown();
    await expect(
      resendInvitation(actor, { invitationId: id }),
    ).rejects.toBeInstanceOf(Unavailable);

    expect(await getInvitationPreview(oldToken)).toMatchObject({
      id,
      status: "pending",
    });
  });

  it("follows the same rules as other invite actions", async () => {
    const admin = await makeUser("Xan");
    const { actor, workspace } = await makeWorkspace(admin);
    const guest = await makeUser("Yui");
    const { id } = await inviteMember(actor, {
      email: guest.email,
      role: "responder",
    });

    // Another workspace's admin: the invite does not exist for them.
    const outsider = await makeWorkspace(await makeUser("Zed"));
    await expect(
      resendInvitation(outsider.actor, { invitationId: id }),
    ).rejects.toBeInstanceOf(NotFound);

    // An accepted invite cannot be resent; a responder cannot resend at all.
    await acceptInvitation(guest, { invitationId: id });
    await expect(
      resendInvitation(actor, { invitationId: id }),
    ).rejects.toMatchObject({ reason: "INVITATION_ACCEPTED" });
    const responder = await getWorkspaceContext(guest, workspace.slug);
    await expect(
      resendInvitation(responder.actor, { invitationId: id }),
    ).rejects.toBeInstanceOf(Forbidden);
  });
});
