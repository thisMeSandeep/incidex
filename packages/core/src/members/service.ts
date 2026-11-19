import type { Executor } from "@incidex/db";
import {
  changeMemberRoleSchema,
  type MemberRole,
  removeMemberSchema,
} from "@incidex/shared";
import { type Actor, assertCan } from "../actor";
import { getDb } from "../db";
import { Conflict, Forbidden, NotFound } from "../errors";
import * as incidentsData from "../incidents/data";
import { parse } from "../validate";
import * as membersData from "./data";

export async function listMembers(actor: Actor) {
  assertCan(actor, "members.read");
  return membersData.listMembers(getDb(), actor.workspaceId);
}

/**
 * Changes a member's role. The last admin cannot be demoted, even when two admins demote
 * each other at the same moment (see `guardAdmins`). A member demoted to viewer stops being
 * commander of any incident.
 */
export async function changeMemberRole(actor: Actor, input: unknown) {
  const { userId, role } = parse(changeMemberRoleSchema, input);
  assertCan(actor, "members.manage");

  await getDb().transaction(async (tx) => {
    const target = await guardAdmins(tx, actor, userId, {
      actorMustBeAdmin: true,
      removesAdmin: (current) => current === "admin" && role !== "admin",
    });
    if (target.role !== role) {
      await membersData.updateMemberRole(tx, actor.workspaceId, userId, role);
      // Viewers cannot command incidents (06-data-model.md §7.2), so they stop commanding.
      if (role === "viewer") {
        await incidentsData.clearCommander(tx, actor.workspaceId, userId);
      }
    }
  });
}

/** Removes a member. Their incidents and action items stay; assignments are cleared. */
export async function removeMember(actor: Actor, input: unknown) {
  const { userId } = parse(removeMemberSchema, input);
  assertCan(actor, "members.manage");

  await getDb().transaction(async (tx) => {
    await guardAdmins(tx, actor, userId, {
      actorMustBeAdmin: true,
      removesAdmin: (current) => current === "admin",
    });
    await membersData.deleteMember(tx, actor.workspaceId, userId);
  });
}

/** The actor leaves the workspace. The last admin cannot leave. */
export async function leaveWorkspace(actor: Actor) {
  assertCan(actor, "workspace.leave");

  await getDb().transaction(async (tx) => {
    await guardAdmins(tx, actor, actor.id, {
      actorMustBeAdmin: false,
      removesAdmin: (current) => current === "admin",
    });
    await membersData.deleteMember(tx, actor.workspaceId, actor.id);
  });
}

/**
 * Runs inside the transaction, before any membership change:
 *
 * 1. Locks the workspace's admin rows (`FOR UPDATE`). A concurrent change waits here and
 *    then sees this one's result, which closes the last-admin race (write skew).
 * 2. Re-checks the actor against the locked rows. `actor.role` was read before the
 *    transaction; if another admin demoted the actor in the meantime, it is stale.
 * 3. Refuses a change that would leave the workspace with no admin.
 */
async function guardAdmins(
  tx: Executor,
  actor: Actor,
  targetUserId: string,
  rule: {
    actorMustBeAdmin: boolean;
    removesAdmin: (currentRole: MemberRole) => boolean;
  },
) {
  const adminIds = await membersData.lockAdmins(tx, actor.workspaceId);

  if (rule.actorMustBeAdmin && !adminIds.includes(actor.id)) {
    throw new Forbidden("You are no longer an admin of this workspace.");
  }

  const target = await membersData.findMembership(
    tx,
    actor.workspaceId,
    targetUserId,
  );
  if (!target) throw new NotFound("Member");

  if (rule.removesAdmin(target.role) && adminIds.length <= 1) {
    throw new Conflict(
      "LAST_ADMIN",
      "A workspace needs at least one admin. Make someone else an admin first.",
    );
  }
  return target;
}
