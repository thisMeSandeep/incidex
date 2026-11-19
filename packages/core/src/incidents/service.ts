import {
  createIncidentSchema,
  incidentIdSchema,
  listIncidentsSchema,
  updateIncidentSchema,
} from "@incidex/shared";
import { type Actor, assertCan } from "../actor";
import { getDb } from "../db";
import { Forbidden, NotFound, ValidationFailed } from "../errors";
import * as membersData from "../members/data";
import { parse } from "../validate";
import { decodeCursor, encodeCursor } from "./cursor";
import * as incidentsData from "./data";

/** Opens an incident. It starts as `investigating`, with no commander. */
export async function createIncident(actor: Actor, input: unknown) {
  const data = parse(createIncidentSchema, input);
  assertCan(actor, "incidents.write");
  // created_by_user_id points at users. Agents get their own author column in step 2.1.
  if (actor.type !== "human") {
    throw new Forbidden("Only people can open incidents for now.");
  }

  const db = getDb();
  const { id } = await incidentsData.insertIncident(db, {
    workspaceId: actor.workspaceId,
    title: data.title,
    description: data.description,
    severity: data.severity,
    startedAt: data.startedAt ?? new Date(),
    createdByUserId: actor.id,
  });
  return mustFind(actor, id);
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
  return mustFind(actor, parsed.data.incidentId);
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
 * Status changes are not restricted yet: any status can follow any other. Step 2.3 adds
 * the allowed transitions.
 */
export async function updateIncident(actor: Actor, input: unknown) {
  const { incidentId, commanderId, ...fields } = parse(
    updateIncidentSchema,
    input,
  );
  const touchesFields = Object.values(fields).some((v) => v !== undefined);
  if (touchesFields) assertCan(actor, "incidents.write");
  if (commanderId !== undefined) assertCan(actor, "incidents.command");

  await getDb().transaction(async (tx) => {
    if (commanderId) {
      // Locked until commit: the commander cannot be removed or demoted to viewer between
      // this check and the update below.
      const member = await membersData.findMembershipForShare(
        tx,
        actor.workspaceId,
        commanderId,
      );
      if (!member) {
        throw new ValidationFailed({
          commanderId: "The commander must be a member of this workspace.",
        });
      }
      if (member.role === "viewer") {
        throw new ValidationFailed({
          commanderId:
            "A viewer can't be commander. Make them a responder first.",
        });
      }
    }
    const updated = await incidentsData.updateIncident(
      tx,
      actor.workspaceId,
      incidentId,
      { ...fields, commanderId },
    );
    if (!updated) throw new NotFound("Incident");
  });

  return mustFind(actor, incidentId);
}

async function mustFind(actor: Actor, incidentId: string) {
  const incident = await incidentsData.findIncident(
    getDb(),
    actor.workspaceId,
    incidentId,
  );
  if (!incident) throw new NotFound("Incident");
  return incident;
}
