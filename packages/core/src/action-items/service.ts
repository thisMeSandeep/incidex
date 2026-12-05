import type { Executor } from "@incidex/db";
import {
  actionItemIdSchema,
  createActionItemSchema,
  incidentIdSchema,
  setActionItemDoneSchema,
  updateActionItemSchema,
} from "@incidex/shared";
import { type Actor, assertCan, authorColumns } from "../actor";
import { assertRoom } from "../agent-limits";
import { getDb } from "../db";
import { NotFound } from "../errors";
import { publishRowEvent } from "../events/service";

import { type Idempotency, once } from "../idempotency/service";
import * as incidentsData from "../incidents/data";
import { lockAssignee } from "../members/service";
import { parse } from "../validate";
import * as actionItemsData from "./data";

// Same role rules as incidents (docs/06-data-model.md §7.1): everyone in the workspace reads
// them, admins and responders change them. Items on a resolved incident can still be added
// and changed: follow-up work usually starts after resolution.

// Per incident. Far more than real work needs; a loop reaches it.
const MAX_ACTION_ITEMS_PER_AGENT = 100;

/** An incident's action items, oldest first. An unknown incident is NotFound, not []. */
export async function listActionItems(actor: Actor, input: unknown) {
  assertCan(actor, "incidents.read");
  const parsed = incidentIdSchema.safeParse(input);
  if (!parsed.success) throw new NotFound("Incident");
  const { incidentId } = parsed.data;

  const db = getDb();
  if (
    !(await incidentsData.incidentExists(db, actor.workspaceId, incidentId))
  ) {
    throw new NotFound("Incident");
  }
  return actionItemsData.listActionItems(db, actor.workspaceId, incidentId);
}

export async function createActionItem(
  actor: Actor,
  input: unknown,
  idempotency?: Idempotency,
) {
  const data = parse(createActionItemSchema, input);
  const { incidentId, title, ownerId, dueDate } = data;
  assertCan(actor, "actionItems.write");

  const item = await once(
    actor,
    idempotency,
    "createActionItem",
    data,
    async (tx) => {
      if (
        !(await incidentsData.incidentExists(tx, actor.workspaceId, incidentId))
      ) {
        throw new NotFound("Incident");
      }
      if (ownerId)
        await lockAssignee(tx, actor.workspaceId, ownerId, "ownerId");
      await assertRoom(
        actor,
        () =>
          actionItemsData.countByAgent(
            tx,
            actor.workspaceId,
            incidentId,
            actor.id,
          ),
        MAX_ACTION_ITEMS_PER_AGENT,
        "action items",
      );
      const row = await actionItemsData.insertActionItem(tx, {
        workspaceId: actor.workspaceId,
        incidentId,
        title,
        ownerId: ownerId ?? null,
        dueDate: dueDate ?? null,
        ...authorColumns(actor),
      });
      return mustFind(tx, actor, row.id);
    },
  );
  await publishRowEvent(actor.workspaceId, incidentId, "actionItem", {
    op: "upsert",
    row: item,
  });
  return item;
}

/** Changes the fields given and leaves the others alone (like updateIncident). */
export async function updateActionItem(actor: Actor, input: unknown) {
  const { actionItemId, ...changes } = parse(updateActionItemSchema, input);
  assertCan(actor, "actionItems.write");

  await getDb().transaction(async (tx) => {
    if (changes.ownerId) {
      await lockAssignee(tx, actor.workspaceId, changes.ownerId, "ownerId");
    }
    const updated = await actionItemsData.updateActionItem(
      tx,
      actor.workspaceId,
      actionItemId,
      changes,
    );
    if (!updated) throw new NotFound("Action item");
  });
  return publishItem(actor, actionItemId);
}

/** Marks done or not done. Sending the same value twice is harmless (no toggle). */
export async function setActionItemDone(actor: Actor, input: unknown) {
  const { actionItemId, done } = parse(setActionItemDoneSchema, input);
  assertCan(actor, "actionItems.write");
  const updated = await actionItemsData.setActionItemDone(
    getDb(),
    actor.workspaceId,
    actionItemId,
    done,
  );
  if (!updated) throw new NotFound("Action item");
  return publishItem(actor, actionItemId);
}

export async function deleteActionItem(actor: Actor, input: unknown) {
  const { actionItemId } = parse(actionItemIdSchema, input);
  assertCan(actor, "actionItems.write");
  const deleted = await actionItemsData.deleteActionItem(
    getDb(),
    actor.workspaceId,
    actionItemId,
  );
  if (!deleted) throw new NotFound("Action item");
  await publishRowEvent(actor.workspaceId, deleted.incidentId, "actionItem", {
    op: "delete",
    id: deleted.id,
  });
}

/** Reads the item as committed and announces it (step 4.5). */
async function publishItem(actor: Actor, actionItemId: string) {
  const item = await mustFind(getDb(), actor, actionItemId);
  await publishRowEvent(actor.workspaceId, item.incidentId, "actionItem", {
    op: "upsert",
    row: item,
  });
  return item;
}

async function mustFind(db: Executor, actor: Actor, actionItemId: string) {
  const item = await actionItemsData.findActionItem(
    db,
    actor.workspaceId,
    actionItemId,
  );
  if (!item) throw new NotFound("Action item");
  return item;
}
