import type { Executor } from "@incidex/db";
import {
  changeMemberRoleSchema,
  type MemberRole,
  removeMemberSchema,
} from "@incidex/shared";
import * as actionItemsData from "../action-items/data";
import { type Actor, assertCan } from "../actor";
import { getDb } from "../db";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "../errors";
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
 * commander of any incident and owner of any action item.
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
      // Viewers cannot be given work (06-data-model.md §7.2): they stop commanding
      // incidents and owning action items.
      if (role === "viewer") {
        await incidentsData.clearCommander(tx, actor.workspaceId, userId);
        await actionItemsData.clearOwner(tx, actor.workspaceId, userId);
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

/**
 * Checks that `userId` can be given work in the workspace (incident commander, action-item
 * owner): a member who is a responder or admin (docs/06-data-model.md §7.2). Internal to core.
 *
 * Holds a share lock on the member row until the transaction ends, so the person cannot be
 * removed or demoted to viewer between this check and the assignment. A demotion running at
 * the same moment waits for the assignment, then clears it; or the assignment waits for the
 * demotion and is refused here.
 */
export async function lockAssignee(
  tx: Executor,
  workspaceId: string,
  userId: string,
  field: string,
) {
  const member = await membersData.findMembershipForShare(
    tx,
    workspaceId,
    userId,
  );
  if (!member) {
    throw new ValidationFailed({
      [field]: "Choose a member of this workspace.",
    });
  }
  if (member.role === "viewer") {
    throw new ValidationFailed({
      [field]: "A viewer can't be assigned work. Make them a responder first.",
    });
  }
}
