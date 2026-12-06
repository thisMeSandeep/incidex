import type { Executor } from "@incidex/db";
import {
  createIncidentSchema,
  incidentIdSchema,
  listIncidentsSchema,
  updateIncidentSchema,
} from "@incidex/shared";
import { type Actor, assertCan, authorColumns } from "../actor";
import { getDb } from "../db";
import { queueEmbedding } from "../embeddings/service";
import { NotFound } from "../errors";
import { publishRowEvent } from "../events/service";

import { type Idempotency, once } from "../idempotency/service";
import { lockAssignee } from "../members/service";
import * as timelineData from "../timeline-events/data";
import { parse } from "../validate";
import { decodeCursor, encodeCursor } from "./cursor";
import * as incidentsData from "./data";
import { assertStatusChange } from "./status";

/** Opens an incident. It starts as `investigating`, with no commander. */
export async function createIncident(
  actor: Actor,
  input: unknown,
  idempotency?: Idempotency,
) {
  const data = parse(createIncidentSchema, input);
  assertCan(actor, "incidents.write");

  const incident = await once(
    actor,
    idempotency,
    "createIncident",
    data,
    async (tx) => {
      const { id } = await incidentsData.insertIncident(tx, {
        workspaceId: actor.workspaceId,
        title: data.title,
        description: data.description,
        severity: data.severity,
        startedAt: data.startedAt ?? new Date(),
        ...authorColumns(actor),
      });
      return mustFind(tx, actor, id);
    },
  );
  await publishRowEvent(actor.workspaceId, incident.id, "incident", {
    op: "upsert",
    row: incident,
  });
  // In the background (step 5.3); never fails the save.
  await queueEmbedding({
    kind: "incident",
    workspaceId: actor.workspaceId,
    id: incident.id,
  });
  return incident;
}

/**
 * One incident. An id from another workspace, an unknown id, or something that is not an id
 * at all (a mistyped URL) is NotFound: the caller cannot tell these apart, so nothing about
 * other workspaces leaks.
 */
export async function getIncident(actor: Actor, input: unknown) {
  assertCan(actor, "incidents.read");
  const parsed = incidentIdSchema.safeParse(input);
  if (!parsed.success) throw new NotFound("Incident");
  return mustFind(getDb(), actor, parsed.data.incidentId);
}

/**
 * A page of incidents, newest first, filtered by status, severity and keyword search.
 * Pass `nextCursor` back as `cursor` for the next page; it is null on the last page.
 */
export async function listIncidents(actor: Actor, input: unknown = {}) {
  const { status, severity, q, cursor, limit } = parse(
    listIncidentsSchema,
    input,
  );
  assertCan(actor, "incidents.read");

  // One row more than asked for tells whether another page exists.
  const rows = await incidentsData.listIncidents(getDb(), actor.workspaceId, {
    statuses: status,
    severities: severity,
    search: q,
    after: cursor ? decodeCursor(cursor) : undefined,
    limit: limit + 1,
  });
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(({ cursorStartedAt: _, ...item }) => item),
    nextCursor:
      rows.length > limit && last
        ? encodeCursor({ startedAt: last.cursorStartedAt, id: last.id })
        : null,
  };
}

/**
 * Changes the fields given and leaves the others alone, so two people editing different
 * fields at the same time never overwrite each other. On the same field, the later save
 * wins (decided in step 1.5; revisit with live updates in phase 4).
 *
 * A status change must be an allowed move from the status in the database (status.ts), and
 * is written to the timeline in the same transaction, so it records who changed it and when
 * (decided in step 2.3). The whole call is refused if the move is not allowed.
 */
export async function updateIncident(
  actor: Actor,
  input: unknown,
  idempotency?: Idempotency,
) {
  const data = parse(updateIncidentSchema, input);
  const { incidentId, commanderId, ...fields } = data;
  const touchesFields = Object.values(fields).some((v) => v !== undefined);
  if (touchesFields) assertCan(actor, "incidents.write");
  if (commanderId !== undefined) assertCan(actor, "incidents.command");

  // Set only when this call (not a replay of it) recorded a status change on the timeline.
  let statusEventId: string | undefined;
  const incident = await once(
    actor,
    idempotency,
    "updateIncident",
    data,
    async (tx) => {
      // Lock order: the member row (lockAssignee), then the incident row. A demotion locks in
      // the same order (members, then incidents), so the two can never deadlock.
      if (commanderId) {
        await lockAssignee(tx, actor.workspaceId, commanderId, "commanderId");
      }

      let statusChange: { from: string; to: string } | undefined;
      if (fields.status !== undefined) {
        const from = await incidentsData.lockIncidentStatus(
          tx,
          actor.workspaceId,
          incidentId,
        );
        if (!from) throw new NotFound("Incident");
        assertStatusChange(actor, from, fields.status);
        if (from !== fields.status) statusChange = { from, to: fields.status };
      }

      const updated = await incidentsData.updateIncident(
        tx,
        actor.workspaceId,
        incidentId,
        { ...fields, commanderId },
      );
      if (!updated) throw new NotFound("Incident");

      if (statusChange) {
        ({ id: statusEventId } = await timelineData.insertTimelineEvent(tx, {
          workspaceId: actor.workspaceId,
          incidentId,
          occurredAt: new Date(),
          eventType: "action",
          body: `Status changed from ${statusChange.from} to ${statusChange.to}.`,
          ...authorColumns(actor),
        }));
      }
      return mustFind(tx, actor, incidentId);
    },
  );
  // After the commit (step 4.5). The status change's timeline event too, read as committed.
  await publishRowEvent(actor.workspaceId, incidentId, "incident", {
    op: "upsert",
    row: incident,
  });
  // A changed title or description cleared the embedding (step 5.3).
  if (fields.title !== undefined || fields.description !== undefined) {
    await queueEmbedding({
      kind: "incident",
      workspaceId: actor.workspaceId,
      id: incidentId,
    });
  }
  if (statusEventId) {
    const event = await timelineData.findTimelineEvent(
      getDb(),
      actor.workspaceId,
      statusEventId,
    );
    if (event) {
      await publishRowEvent(actor.workspaceId, incidentId, "timelineEvent", {
        op: "upsert",
        row: event,
      });
    }
  }
  return incident;
}

async function mustFind(db: Executor, actor: Actor, incidentId: string) {
  const incident = await incidentsData.findIncident(
    db,
    actor.workspaceId,
    incidentId,
  );
  if (!incident) throw new NotFound("Incident");
  return incident;
}
