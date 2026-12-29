// The audit log (step 7.2): what agents called, with which arguments, and what came of it. The
// timeline cannot be this record: people edit and delete its events, and it shows neither reads
// nor refused calls.
import {
  type AuditKind,
  type AuditOutcome,
  auditLogSchema,
} from "@incidex/shared";
import { type Actor, assertCan } from "../actor";
import { listAgents } from "../agents/data";
import { getDb } from "../db";
import { parse } from "../validate";
import * as auditData from "./data";
import { safeInput, safeText } from "./input";

const MAX_ERROR = 1_000;

export interface AgentCall {
  tokenId: string;
  kind: AuditKind;
  name: string;
  /** As it was sent, valid or not. Masked and shortened here. */
  input: unknown;
  outcome: AuditOutcome;
  /** What the agent was told, when it failed. */
  error?: string;
  /** The incident it was about, if it succeeded. */
  incidentId?: string;
  durationMs: number;
}

/**
 * Records a finished call. Never throws: what the agent did is committed by now, and telling it
 * that the call failed would be wrong. A call that could not be recorded is in the server's log.
 */
export async function recordAgentCall(
  actor: Actor,
  call: AgentCall,
): Promise<void> {
  if (actor.type !== "agent") return;
  const { workspaceId, id: agentId } = actor;
  try {
    const db = getDb();
    // Refused calls have no limit of their own: a loop would fill the table with them.
    if (
      call.outcome === "limited" &&
      (await auditData.limitedRecently(db, workspaceId, agentId, call.tokenId))
    ) {
      return;
    }
    await auditData.insertEntry(db, {
      ...call,
      workspaceId,
      agentId,
      input: safeInput(call.input),
      error: call.error && safeText(call.error, MAX_ERROR),
      durationMs: Math.round(call.durationMs),
    });
  } catch (error) {
    console.error(
      `Could not record ${call.kind} ${call.name} of agent ${agentId}:`,
      error,
    );
  }
}

/**
 * A page of the log, newest first. Pass `nextBefore` back as `before` for older entries. By entry
 * and not by page number: new calls arrive all the time and would shift the pages.
 */
export async function listAuditLog(actor: Actor, input: unknown = {}) {
  assertCan(actor, "audit.read");
  const filters = parse(auditLogSchema, input);
  const db = getDb();
  const [rows, agents, names] = await Promise.all([
    auditData.listEntries(db, actor.workspaceId, {
      ...filters,
      limit: filters.limit + 1,
    }),
    listAgents(db, actor.workspaceId),
    auditData.listNames(db, actor.workspaceId),
  ]);
  const items = rows.slice(0, filters.limit);
  return {
    items,
    nextBefore: rows.length > filters.limit ? items.at(-1)?.id : undefined,
    /** What there is to filter by. */
    agents: agents.map(({ id, name }) => ({ id, name })),
    names,
  };
}
