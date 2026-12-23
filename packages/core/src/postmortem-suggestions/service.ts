// Suggestions for the postmortem (step 6.5): text an agent proposes for a section. The
// postmortem is a shared document that agents never write (CLAUDE.md rule 6), so the text waits
// here as a row until a person adds it to the section, in their own editor, or dismisses it.
import type { Executor } from "@incidex/db";
import {
  decideSuggestionSchema,
  incidentIdSchema,
  suggestionEventIds,
  suggestPostmortemSectionSchema,
} from "@incidex/shared";
import { type Actor, assertCan, authorColumns } from "../actor";
import { assertRoom } from "../agent-limits";
import { getDb } from "../db";
import { findDocumentStatus } from "../documents/data";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "../errors";
import { publishRowEvent } from "../events/service";
import { type Idempotency, once } from "../idempotency/service";
import { incidentExists } from "../incidents/data";
import { listTimelineEvents } from "../timeline-events/data";
import { parse } from "../validate";
import * as suggestionsData from "./data";

// Per incident, decided ones included. Seven sections, a few attempts each; a loop reaches it.
const MAX_SUGGESTIONS_PER_AGENT = 30;

/** The incident's undecided suggestions, oldest first. An unknown incident is NotFound. */
export async function listPostmortemSuggestions(actor: Actor, input: unknown) {
  assertCan(actor, "incidents.read");
  const parsed = incidentIdSchema.safeParse(input);
  if (!parsed.success) throw new NotFound("Incident");
  const { incidentId } = parsed.data;
  const db = getDb();
  if (!(await incidentExists(db, actor.workspaceId, incidentId))) {
    throw new NotFound("Incident");
  }
  return suggestionsData.listPendingSuggestions(
    db,
    actor.workspaceId,
    incidentId,
  );
}

export async function suggestPostmortemSection(
  actor: Actor,
  input: unknown,
  idempotency?: Idempotency,
) {
  const data = parse(suggestPostmortemSectionSchema, input);
  const { incidentId, ...values } = data;
  assertCan(actor, "incidents.write");

  const suggestion = await once(
    actor,
    idempotency,
    "suggestPostmortemSection",
    data,
    async (tx) => {
      await assertResolved(
        tx,
        actor,
        incidentId,
        "The incident is not resolved, so its postmortem is not open yet. Only a person can resolve it: tell the person you are working with.",
      );
      await assertOwnEvents(tx, actor, incidentId, values.text);
      await assertRoom(
        actor,
        () =>
          suggestionsData.countByAgent(
            tx,
            actor.workspaceId,
            incidentId,
            actor.id,
          ),
        MAX_SUGGESTIONS_PER_AGENT,
        "postmortem suggestions",
      );
      const { id } = await suggestionsData.insertSuggestion(tx, {
        workspaceId: actor.workspaceId,
        incidentId,
        ...values,
        ...authorColumns(actor),
      });
      return mustFind(tx, actor, id);
    },
  );
  // A replayed call returns the first one's row, which may be decided by now: then it must not
  // come back on the pages.
  const now = await suggestionsData.findSuggestion(
    getDb(),
    actor.workspaceId,
    suggestion.id,
  );
  if (now?.status === "pending") {
    await publishRowEvent(
      actor.workspaceId,
      incidentId,
      "postmortemSuggestion",
      { op: "upsert", row: now },
    );
  }
  return suggestion;
}

/**
 * Accepts or dismisses a suggestion. People only, and the first decision counts: a second one is
 * a Conflict, so two people accepting at once cannot add the text twice. The caller adds the
 * text to the document after this succeeds.
 */
export async function decidePostmortemSuggestion(actor: Actor, input: unknown) {
  if (actor.type === "agent") {
    throw new Forbidden(
      "Agents can't accept or dismiss postmortem suggestions: a person decides.",
    );
  }
  assertCan(actor, "incidents.write");
  const { suggestionId, decision } = parse(decideSuggestionSchema, input);
  const suggestion = await getDb().transaction(async (tx) => {
    const row = await mustFind(tx, actor, suggestionId);
    if (decision === "accepted") {
      await assertResolved(
        tx,
        actor,
        row.incidentId,
        "The incident is not resolved. Resolve it to write its postmortem.",
      );
    }
    const decided = await suggestionsData.decideSuggestion(
      tx,
      actor.workspaceId,
      suggestionId,
      decision,
      actor.id,
    );
    if (!decided) {
      throw new Conflict(
        "suggestion_decided",
        "Someone already added or dismissed this suggestion.",
      );
    }
    return row;
  });
  await publishRowEvent(
    actor.workspaceId,
    suggestion.incidentId,
    "postmortemSuggestion",
    { op: "delete", id: suggestion.id },
  );
}

async function mustFind(db: Executor, actor: Actor, suggestionId: string) {
  const row = await suggestionsData.findSuggestion(
    db,
    actor.workspaceId,
    suggestionId,
  );
  if (!row) throw new NotFound("Suggestion");
  return row;
}

async function assertResolved(
  db: Executor,
  actor: Actor,
  incidentId: string,
  message: string,
) {
  const row = await findDocumentStatus(db, {
    workspaceId: actor.workspaceId,
    incidentId,
    kind: "postmortem",
  });
  if (!row) throw new NotFound("Incident");
  if (row.incidentStatus !== "resolved") {
    throw new Conflict("incident_not_resolved", message);
  }
}

/** Every link names an event of this incident. Said now, while the agent can still fix it. */
async function assertOwnEvents(
  db: Executor,
  actor: Actor,
  incidentId: string,
  text: string,
) {
  const wanted = suggestionEventIds(text);
  if (wanted.length === 0) return;
  const events = await listTimelineEvents(db, actor.workspaceId, incidentId);
  const known = new Set(events.map((event) => event.id));
  const unknown = wanted.find((id) => !known.has(id));
  if (unknown !== undefined) {
    throw new ValidationFailed({
      text: `[[evt:${unknown.slice(0, 50)}]] is not an event of this incident. Use the id of a timeline event from get_incident, or leave the link out.`,
    });
  }
}
