import { invitations } from "@incidex/db";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb } from "../src/db";
import { devOutbox } from "../src/email/mailer";
import { Conflict, Forbidden, NotFound } from "../src/errors";
import {
  acceptInvitation,
  getInvitationPreview,
  inviteMember,
  listMyInvitations,
  listPendingInvitations,
  revokeInvitation,
} from "../src/services/invitations";
import { changeMemberRole } from "../src/services/members";
import { getWorkspaceContext } from "../src/services/workspaces";
import { lastInviteToken, makeUser, makeWorkspace } from "./helpers";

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
