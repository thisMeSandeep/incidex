import type { Executor } from "@incidex/db";
import {
  addTimelineEventSchema,
  incidentIdSchema,
  timelineEventIdSchema,
  updateTimelineEventSchema,
} from "@incidex/shared";
import {
  type Actor,
  assertCan,
  assertMayDelete,
  assertMayEdit,
  authorColumns,
  editorColumns,
} from "../actor";
import { assertRoom } from "../agent-limits";
import { getDb } from "../db";
import { Conflict, NotFound } from "../errors";
import { publishRowEvent } from "../events/service";

import { type Idempotency, once } from "../idempotency/service";
import * as incidentsData from "../incidents/data";
import { parse } from "../validate";
import * as timelineData from "./data";

// Everyone in the workspace reads the timeline; admins and responders write it
// (docs/06-data-model.md §7.1). Agents add events and edit their own, and never delete
// (§7.2). Events on a resolved incident can still be added and corrected.

// Per incident. Far more than real work needs; a loop reaches it.
const MAX_TIMELINE_EVENTS_PER_AGENT = 500;

/** An incident's timeline, oldest first. An unknown incident is NotFound, not []. */
export async function listTimelineEvents(actor: Actor, input: unknown) {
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
  return timelineData.listTimelineEvents(db, actor.workspaceId, incidentId);
}

export async function addTimelineEvent(
  actor: Actor,
  input: unknown,
  idempotency?: Idempotency,
) {
  const data = parse(addTimelineEventSchema, input);
  const { id, incidentId, occurredAt, eventType, body } = data;
  assertCan(actor, "timelineEvents.write");
  // Set when this id was saved before: the same event sent again (step 4.7).
  let repeated = false;

  const event = await once(
    actor,
    idempotency,
    "addTimelineEvent",
    data,
    async (tx) => {
      if (
        !(await incidentsData.incidentExists(tx, actor.workspaceId, incidentId))
      ) {
        throw new NotFound("Incident");
      }
      await assertRoom(
        actor,
        () =>
          timelineData.countByAgent(
            tx,
            actor.workspaceId,
            incidentId,
            actor.id,
          ),
        MAX_TIMELINE_EVENTS_PER_AGENT,
        "timeline events",
      );
      const values = {
        workspaceId: actor.workspaceId,
        incidentId,
        occurredAt: occurredAt ?? new Date(),
        eventType,
        body,
        ...authorColumns(actor),
      };
      if (!id) {
        const row = await timelineData.insertTimelineEvent(tx, values);
        return mustFind(tx, actor, row.id);
      }
      if (await timelineData.insertTimelineEventWithId(tx, { id, ...values })) {
        return mustFind(tx, actor, id);
      }
      // The id is taken. By this author, on this incident: the same event sent again (an
      // answer that never arrived, an outbox replayed), so return the saved one. Anything
      // else, including another workspace's row, is refused without saying what is there.
      const saved = await timelineData.findTimelineEventAuthor(
        tx,
        actor.workspaceId,
        id,
      );
      const author = authorColumns(actor);
      if (
        saved?.incidentId === incidentId &&
        saved.createdByUserId === author.createdByUserId &&
        saved.createdByAgentId === author.createdByAgentId
      ) {
        repeated = true;
        return mustFind(tx, actor, id);
      }
      throw new Conflict(
        "id_taken",
        "This event's id is already used. Add it again as a new event.",
      );
    },
  );
  // After the commit (step 4.5): pages with the incident open add it. A repeat changed
  // nothing, and was announced the first time.
  if (!repeated) {
    await publishRowEvent(actor.workspaceId, incidentId, "timelineEvent", {
      op: "upsert",
      row: event,
    });
  }
  return event;
}

/**
 * Changes the fields given and leaves the others alone, so two people correcting different
 * fields never overwrite each other. Records who edited it last.
 */
export async function updateTimelineEvent(actor: Actor, input: unknown) {
  const { timelineEventId, ...changes } = parse(
    updateTimelineEventSchema,
    input,
  );
  assertCan(actor, "timelineEvents.write");

  const db = getDb();
  if (actor.type === "agent") {
    // The author never changes after insert, so this check cannot go stale before the update.
    const row = await timelineData.findTimelineEventAuthor(
      db,
      actor.workspaceId,
      timelineEventId,
    );
    if (!row) throw new NotFound("Timeline event");
    assertMayEdit(actor, row, "timeline events");
  }
  const updated = await timelineData.updateTimelineEvent(
    db,
    actor.workspaceId,
    timelineEventId,
    { ...changes, ...editorColumns(actor) },
  );
  if (!updated) throw new NotFound("Timeline event");
  const event = await mustFind(getDb(), actor, timelineEventId);
  await publishRowEvent(actor.workspaceId, event.incidentId, "timelineEvent", {
    op: "upsert",
    row: event,
  });
  return event;
}

/** Deletes the event for good (hard delete, decided in step 2.2). People only. */
export async function deleteTimelineEvent(actor: Actor, input: unknown) {
  const { timelineEventId } = parse(timelineEventIdSchema, input);
  assertCan(actor, "timelineEvents.write");
  assertMayDelete(actor, "timeline events");
  const deleted = await timelineData.deleteTimelineEvent(
    getDb(),
    actor.workspaceId,
    timelineEventId,
  );
  if (!deleted) throw new NotFound("Timeline event");
  await publishRowEvent(
    actor.workspaceId,
    deleted.incidentId,
    "timelineEvent",
    { op: "delete", id: deleted.id },
  );
}

async function mustFind(db: Executor, actor: Actor, timelineEventId: string) {
  const event = await timelineData.findTimelineEvent(
    db,
    actor.workspaceId,
    timelineEventId,
  );
  if (!event) throw new NotFound("Timeline event");
  return event;
}
