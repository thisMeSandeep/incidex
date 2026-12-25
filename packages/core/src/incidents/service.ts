import type { Executor } from "@incidex/db";
import { incidents } from "@incidex/db";
import {
  createIncidentSchema,
  incidentIdSchema,
  incidentPageSchema,
  listIncidentsSchema,
  NO_COMMANDER,
  searchSimilarIncidentsSchema,
  updateIncidentSchema,
} from "@incidex/shared";
import { type Actor, assertCan, authorColumns } from "../actor";
import { getDb } from "../db";
import * as embeddingsData from "../embeddings/data";
import { embedQuery, type QueryVector, queryModel } from "../embeddings/query";
import { hybridSearch, inHitOrder } from "../embeddings/search";
import { incidentText, queueEmbedding } from "../embeddings/service";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "../errors";
import { publishRowEvent } from "../events/service";
import { type Idempotency, once } from "../idempotency/service";
import { lockAssignee } from "../members/service";
import * as solutionsData from "../solutions/data";
import { keywordText } from "../solutions/keywords";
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
 * The list for the web page: numbered pages with a total, any order, and a search that also
 * finds parts of words and commanders. A page past the end is the last one: a filter, a longer
 * page or an old link can leave someone there.
 */
export async function listIncidentsPage(actor: Actor, input: unknown = {}) {
  const { status, severity, q, commander, sort, order, page, limit } = parse(
    incidentPageSchema,
    input,
  );
  assertCan(actor, "incidents.read");

  const filters = {
    statuses: status,
    severities: severity,
    search: q,
    commanderId: commander === NO_COMMANDER ? null : commander,
  };
  const db = getDb();
  const total = await incidentsData.countPage(db, actor.workspaceId, filters);
  const pages = Math.max(1, Math.ceil(total / limit));
  const shown = Math.min(page, pages);
  const items = await incidentsData.listPage(db, actor.workspaceId, {
    ...filters,
    sort,
    order,
    offset: (shown - 1) * limit,
    limit,
  });
  return { items, total, page: shown, pages, limit };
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

/**
 * "Take command" on the overview page (step U.4): only when nobody has it. Unlike choosing a commander on
 * the incident page, it never replaces someone who took it since the page was loaded.
 */
export async function takeCommand(actor: Actor, input: unknown) {
  const { incidentId } = parse(incidentIdSchema, input);
  assertCan(actor, "incidents.command");
  if (actor.type === "agent") {
    throw new Forbidden("Agents can't be the commander. Ask a person.");
  }
  const incident = await getDb().transaction(async (tx) => {
    // The member row first, then the incident, as in updateIncident.
    await lockAssignee(tx, actor.workspaceId, actor.id, "commanderId");
    const taken = await incidentsData.takeEmptyCommand(
      tx,
      actor.workspaceId,
      incidentId,
      actor.id,
    );
    const current = await mustFind(tx, actor, incidentId);
    if (!taken) {
      throw new Conflict(
        "commander_taken",
        `${current.commanderName ?? "Someone else"} is already the commander.`,
      );
    }
    return current;
  });
  await publishRowEvent(actor.workspaceId, incidentId, "incident", {
    op: "upsert",
    row: incident,
  });
  return incident;
}

/**
 * Deletes an incident with its timeline, findings, action items and documents (the foreign keys
 * do it). Solutions recorded on it stay, linked to nothing. Admins only (06-data-model.md §7.1).
 */
export async function deleteIncident(actor: Actor, input: unknown) {
  const { incidentId } = parse(incidentIdSchema, input);
  assertCan(actor, "incidents.delete");
  const deleted = await incidentsData.deleteIncident(
    getDb(),
    actor.workspaceId,
    incidentId,
  );
  if (!deleted) throw new NotFound("Incident");
  // Whoever has it open is told.
  await publishRowEvent(actor.workspaceId, incidentId, "incident", {
    op: "delete",
    id: incidentId,
  });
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

/**
 * Incidents like one (step 5.4): with `incidentId`, the workspace's incidents closest to it in
 * meaning (itself left out); with `q`, those matching the words or their meaning, like a
 * solution search. Each comes with how it matched and the solutions recorded on it, which is
 * what someone looking at a similar incident wants: how it was fixed.
 */
export async function searchSimilarIncidents(actor: Actor, input: unknown) {
  assertCan(actor, "incidents.read");
  const { incidentId, q, limit } = parse(searchSimilarIncidentsSchema, input);
  const db = getDb();
  let text: string | undefined;
  let meaning: QueryVector;
  if (incidentId) {
    const source = await embeddingsData.findIncidentForSimilarity(
      db,
      actor.workspaceId,
      incidentId,
    );
    if (!source) throw new NotFound("Incident");
    // Its stored embedding when the search model made it; otherwise (just saved, or another
    // model) its text is embedded now.
    meaning =
      source.embedding && source.embeddingModel === queryModel()
        ? {
            status: "used",
            vector: source.embedding,
            model: source.embeddingModel,
          }
        : await embedQuery(incidentText(source));
    // By meaning only: as keywords, a whole description would need every word to match.
    if (meaning.status !== "used") {
      return { items: [], byMeaning: meaning.status };
    }
  } else {
    const query = q ?? "";
    const words = keywordText(query);
    const wordsUsable = !(await solutionsData.isEmptyKeywordQuery(db, words));
    meaning = await embedQuery(query);
    if (!wordsUsable && meaning.status !== "used") {
      throw new ValidationFailed({
        q: "These words are too common to search for (like the, of, and). Describe the problem: the error, the service, what users see.",
      });
    }
    text = wordsUsable ? words : undefined;
  }

  const hits = await hybridSearch(incidents, actor.workspaceId, {
    text,
    meaning,
    excludeId: incidentId,
    limit,
  });
  const ids = hits.map((hit) => hit.id);
  const [rows, fixes] = await Promise.all([
    incidentsData.findIncidentSummaries(db, actor.workspaceId, ids),
    solutionsData.solutionTitlesForIncidents(db, actor.workspaceId, ids),
  ]);
  const items = inHitOrder(hits, rows).map((incident) => ({
    ...incident,
    solutions: fixes
      .filter((fix) => fix.incidentId === incident.id)
      .map(({ id, title }) => ({ id, title })),
  }));
  return { items, byMeaning: meaning.status };
}
