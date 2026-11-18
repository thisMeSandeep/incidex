import { members } from "@incidex/db";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { SessionUser } from "../src/auth";
import { getDb } from "../src/db";
import { Conflict, Forbidden, NotFound } from "../src/errors";
import {
  acceptInvitation,
  getInvitationPreview,
  inviteMember,
} from "../src/services/invitations";
import {
  changeMemberRole,
  leaveWorkspace,
  listMembers,
  removeMember,
} from "../src/services/members";
import { getWorkspaceContext } from "../src/services/workspaces";
import { lastInviteToken, makeUser, makeWorkspace } from "./helpers";

/** A workspace with `ana` (admin) plus the given members, joined through real invites. */
async function team(roles: Record<string, "admin" | "responder" | "viewer">) {
  const ana = await makeUser("Ana");
  const { actor, workspace } = await makeWorkspace(ana);
  const people: Record<string, SessionUser> = { ana };
  for (const [name, role] of Object.entries(roles)) {
    const user = await makeUser(name);
    await inviteMember(actor, { email: user.email, role });
    const { id } = await getInvitationPreview(lastInviteToken(user.email));
    await acceptInvitation(user, { invitationId: id });
    people[name] = user;
  }
  const actorOf = async (name: string) =>
    (await getWorkspaceContext(people[name] as SessionUser, workspace.slug))
      .actor;
  return { workspace, people, actorOf };
}

describe("listMembers", () => {
  it("lists everyone, admins first; viewers may read it", async () => {
    const { actorOf } = await team({ Cy: "viewer", Bo: "responder" });
    const list = await listMembers(await actorOf("Cy"));
    expect(list.map((m) => m.role)).toEqual(["admin", "responder", "viewer"]);
  });
});

describe("changeMemberRole", () => {
  it("an admin changes a role", async () => {
    const { people, actorOf } = await team({ Bo: "viewer" });
    await changeMemberRole(await actorOf("ana"), {
      userId: people.Bo?.id,
      role: "responder",
    });
    expect((await actorOf("Bo")).role).toBe("responder");
  });

  it("a responder cannot change roles", async () => {
    const { people, actorOf } = await team({ Bo: "responder", Cy: "viewer" });
    await expect(
      changeMemberRole(await actorOf("Bo"), {
        userId: people.Cy?.id,
        role: "admin",
      }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("refuses to demote the last admin", async () => {
    const { people, actorOf } = await team({});
    await expect(
      changeMemberRole(await actorOf("ana"), {
        userId: people.ana?.id,
        role: "viewer",
      }),
    ).rejects.toMatchObject({ reason: "LAST_ADMIN" });
  });

  it("allows demoting an admin while another admin remains", async () => {
    const { people, actorOf } = await team({ Bo: "admin" });
    await changeMemberRole(await actorOf("Bo"), {
      userId: people.ana?.id,
      role: "viewer",
    });
    expect((await actorOf("ana")).role).toBe("viewer");
  });

  it("two admins demoting each other at the same moment leaves exactly one admin", async () => {
    const { workspace, people, actorOf } = await team({ Bo: "admin" });
    const [anaActor, boActor] = [await actorOf("ana"), await actorOf("Bo")];

    const results = await Promise.allSettled([
      changeMemberRole(anaActor, { userId: people.Bo?.id, role: "viewer" }),
      changeMemberRole(boActor, { userId: people.ana?.id, role: "viewer" }),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    // The loser was either already demoted (Forbidden) or would remove the last admin.
    expect(
      rejected?.status === "rejected" &&
        (rejected.reason instanceof Forbidden ||
          rejected.reason instanceof Conflict),
    ).toBe(true);

    const members = await listMembers({
      type: "human",
      id: people.ana?.id ?? "",
      workspaceId: workspace.id,
      role: "viewer",
    });
    expect(members.filter((m) => m.role === "admin")).toHaveLength(1);
  });

  it("waits for a concurrent role change, then re-checks with fresh data", async () => {
    // Deterministic version of the race: this test plays "the other admin" with its own
    // transaction, holding the admin-row lock while the service call starts.
    const { workspace, people, actorOf } = await team({ Bo: "admin" });
    const ana = people.ana as SessionUser;
    const bo = people.Bo as SessionUser;
    const boActor = await actorOf("Bo"); // read before the change: role "admin"

    let lockTaken!: () => void;
    const locked = new Promise<void>((resolve) => {
      lockTaken = resolve;
    });
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });

    // "Ana" locks the admin rows and, while holding them, demotes Bo.
    const other = getDb().transaction(async (tx) => {
      await tx.execute(
        sql`SELECT user_id FROM members WHERE workspace_id = ${workspace.id} AND role = 'admin' FOR UPDATE`,
      );
      lockTaken();
      await released;
      await tx
        .update(members)
        .set({ role: "viewer" })
        .where(
          and(eq(members.workspaceId, workspace.id), eq(members.userId, bo.id)),
        );
    });
    await locked;

    // Meanwhile Bo, still holding an actor that says "admin", tries to demote Ana.
    let settled = false;
    const call = changeMemberRole(boActor, {
      userId: ana.id,
      role: "viewer",
    }).finally(() => {
      settled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(settled).toBe(false); // blocked on the lock, not racing ahead

    release();
    await other;
    // After the wait it sees Bo is no longer an admin, and refuses.
    await expect(call).rejects.toBeInstanceOf(Forbidden);
    expect((await actorOf("ana")).role).toBe("admin");
  });

  it("answers NotFound for a user from another workspace", async () => {
    const { actorOf } = await team({});
    const outsider = await makeUser("Zed");
    await makeWorkspace(outsider);
    await expect(
      changeMemberRole(await actorOf("ana"), {
        userId: outsider.id,
        role: "viewer",
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});

describe("removeMember and leaveWorkspace", () => {
  it("an admin removes a member", async () => {
    const { workspace, people, actorOf } = await team({ Bo: "responder" });
    await removeMember(await actorOf("ana"), { userId: people.Bo?.id });
    await expect(
      getWorkspaceContext(people.Bo as SessionUser, workspace.slug),
    ).rejects.toBeInstanceOf(NotFound);
  });

  it("refuses to remove the last admin", async () => {
    const { people, actorOf } = await team({ Bo: "viewer" });
    await expect(
      removeMember(await actorOf("ana"), { userId: people.ana?.id }),
    ).rejects.toMatchObject({ reason: "LAST_ADMIN" });
  });

  it("a member can leave; the last admin cannot", async () => {
    const { workspace, people, actorOf } = await team({ Bo: "viewer" });
    await leaveWorkspace(await actorOf("Bo"));
    await expect(
      getWorkspaceContext(people.Bo as SessionUser, workspace.slug),
    ).rejects.toBeInstanceOf(NotFound);

    await expect(leaveWorkspace(await actorOf("ana"))).rejects.toMatchObject({
      reason: "LAST_ADMIN",
    });
  });
});
