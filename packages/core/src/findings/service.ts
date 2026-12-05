import type { Executor } from "@incidex/db";
import {
  addFindingSchema,
  findingIdSchema,
  incidentIdSchema,
  updateFindingSchema,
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
import { NotFound } from "../errors";
import { publishRowEvent } from "../events/service";

import { type Idempotency, once } from "../idempotency/service";
import * as incidentsData from "../incidents/data";
import { parse } from "../validate";
import * as findingsData from "./data";

// A finding is a claim about the cause: a hypothesis, or the root cause, with how sure the
// writer is and the evidence. Same role and agent rules as timeline events (§7.1, §7.2):
// a person can correct an agent's finding; an agent edits only its own and never deletes.

// Per incident. Far more than real work needs; a loop reaches it.
const MAX_FINDINGS_PER_AGENT = 100;

/** An incident's findings, oldest first. An unknown incident is NotFound, not []. */
export async function listFindings(actor: Actor, input: unknown) {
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
  return findingsData.listFindings(db, actor.workspaceId, incidentId);
}

export async function addFinding(
  actor: Actor,
  input: unknown,
  idempotency?: Idempotency,
) {
  const data = parse(addFindingSchema, input);
  const { incidentId, ...values } = data;
  assertCan(actor, "findings.write");

  const finding = await once(
    actor,
    idempotency,
    "addFinding",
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
          findingsData.countByAgent(
            tx,
            actor.workspaceId,
            incidentId,
            actor.id,
          ),
        MAX_FINDINGS_PER_AGENT,
        "findings",
      );
      const row = await findingsData.insertFinding(tx, {
        workspaceId: actor.workspaceId,
        incidentId,
        ...values,
        ...authorColumns(actor),
      });
      return mustFind(tx, actor, row.id);
    },
  );
  await publishRowEvent(actor.workspaceId, incidentId, "finding", {
    op: "upsert",
    row: finding,
  });
  return finding;
}

/**
 * Changes the fields given (e.g. a hypothesis confirmed as the root cause) and records who
 * edited it last, so a corrected agent finding shows the person who corrected it.
 */
export async function updateFinding(actor: Actor, input: unknown) {
  const { findingId, ...changes } = parse(updateFindingSchema, input);
  assertCan(actor, "findings.write");

  const db = getDb();
  if (actor.type === "agent") {
    // The author never changes after insert, so this check cannot go stale before the update.
    const row = await findingsData.findFindingAuthor(
      db,
      actor.workspaceId,
      findingId,
    );
    if (!row) throw new NotFound("Finding");
    assertMayEdit(actor, row, "findings");
  }
  const updated = await findingsData.updateFinding(
    db,
    actor.workspaceId,
    findingId,
    { ...changes, ...editorColumns(actor) },
  );
  if (!updated) throw new NotFound("Finding");
  const finding = await mustFind(getDb(), actor, findingId);
  await publishRowEvent(actor.workspaceId, finding.incidentId, "finding", {
    op: "upsert",
    row: finding,
  });
  return finding;
}

/** Deletes the finding for good (hard delete, decided in step 2.2). People only. */
export async function deleteFinding(actor: Actor, input: unknown) {
  const { findingId } = parse(findingIdSchema, input);
  assertCan(actor, "findings.write");
  assertMayDelete(actor, "findings");
  const deleted = await findingsData.deleteFinding(
    getDb(),
    actor.workspaceId,
    findingId,
  );
  if (!deleted) throw new NotFound("Finding");
  await publishRowEvent(actor.workspaceId, deleted.incidentId, "finding", {
    op: "delete",
    id: deleted.id,
  });
}

async function mustFind(db: Executor, actor: Actor, findingId: string) {
  const finding = await findingsData.findFinding(
    db,
    actor.workspaceId,
    findingId,
  );
  if (!finding) throw new NotFound("Finding");
  return finding;
}
