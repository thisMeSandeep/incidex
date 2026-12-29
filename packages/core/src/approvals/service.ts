// The approval queue (step 7.1): an agent that wants to resolve or reopen an incident asks, and
// a person decides. Approving does the change, in the same transaction as the decision.
//
// Lock order, everywhere: the incident's row, then its requests. So a person resolving by hand
// and another one approving never deadlock, and the second sees what the first did.
import {
  APPROVAL_TARGET,
  type ApprovalAction,
  changeStatusSchema,
  decideApprovalSchema,
  type IncidentStatus,
  incidentIdSchema,
  STATUS_TRANSITIONS,
} from "@incidex/shared";
import { type Actor, assertCan } from "../actor";
import { assertRoom } from "../agent-limits";
import { getDb } from "../db";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "../errors";
import { publishRowEvent } from "../events/service";
import { type Idempotency, once } from "../idempotency/service";
import * as incidentsData from "../incidents/data";
import { assertStatusChange } from "../incidents/status";
import {
  publishStatusChange,
  recordStatusChange,
  type StatusChange,
} from "../incidents/status-change";
import { parse } from "../validate";
import * as approvalsData from "./data";

export type Approval = NonNullable<
  Awaited<ReturnType<typeof approvalsData.findApproval>>
>;

// Per incident, decided ones included: an agent that is told no must not ask forever.
const MAX_REQUESTS_PER_AGENT = 10;
const MAX_PENDING = 100;
const DECIDED_ROWS = 20;

/** The approval an actor needs for this move, if any. */
function approvalNeeded(
  actor: Actor,
  from: IncidentStatus,
  to: IncidentStatus,
): ApprovalAction | undefined {
  if (actor.type !== "agent" || from === to) return undefined;
  if (to === "resolved") return "resolve_incident";
  if (from !== "resolved") return undefined;
  if (!STATUS_TRANSITIONS.resolved.includes(to)) {
    throw new Conflict(
      "status_transition",
      "This incident is resolved. If the problem is back, ask to reopen it: set the status to investigating, with a reason.",
    );
  }
  return "reopen_incident";
}

/**
 * Changes an incident's status, or asks a person to when the actor may not do it alone. With
 * `approval` in the result nothing has changed yet. One request at a time waits per incident:
 * asking again, also by another agent, returns the one that is waiting.
 */
export async function changeIncidentStatus(
  actor: Actor,
  input: unknown,
  idempotency?: Idempotency,
) {
  const data = parse(changeStatusSchema, input);
  const { incidentId, status: to, reason } = data;
  assertCan(actor, "incidents.write");
  const { workspaceId } = actor;

  // Set only when this call (not a replay of it) wrote something.
  let recorded: StatusChange | undefined;
  let requested: Approval | undefined;
  let outdated: string[] = [];
  const result = await once(
    actor,
    idempotency,
    "changeIncidentStatus",
    data,
    async (tx) => {
      const from = await incidentsData.lockIncidentStatus(
        tx,
        workspaceId,
        incidentId,
      );
      if (!from) throw new NotFound("Incident");
      const action = approvalNeeded(actor, from, to);
      let approval: Approval | null = null;
      if (action) {
        if (!reason) {
          throw new ValidationFailed({
            reason: `A person has to approve this. Say why the incident should be ${
              action === "resolve_incident" ? "resolved" : "reopened"
            }, and how you checked it`,
          });
        }
        const [waiting] = await approvalsData.listPending(
          tx,
          workspaceId,
          1,
          incidentId,
        );
        if (waiting?.action === action) {
          approval = waiting;
        } else {
          await assertRoom(
            actor,
            () =>
              approvalsData.countByAgent(tx, workspaceId, incidentId, actor.id),
            MAX_REQUESTS_PER_AGENT,
            "requests to resolve or reopen",
          );
          // Only a release without approvals, after a rollback, could leave one behind.
          if (waiting) {
            outdated = await approvalsData.supersedePending(
              tx,
              workspaceId,
              incidentId,
            );
          }
          const { id } = await approvalsData.insertApproval(tx, {
            workspaceId,
            incidentId,
            action,
            reason,
            requestedByAgentId: actor.id,
          });
          approval = await mustFind(tx, actor, id);
          requested = approval;
        }
      } else if (from !== to) {
        assertStatusChange(actor, from, to);
        await incidentsData.updateIncident(tx, workspaceId, incidentId, {
          status: to,
        });
        recorded = await recordStatusChange(tx, actor, incidentId, {
          from,
          to,
        });
      }
      const incident = await incidentsData.findIncident(
        tx,
        workspaceId,
        incidentId,
      );
      if (!incident) throw new NotFound("Incident");
      return { incident, approval };
    },
  );

  // After the commit.
  if (recorded) {
    await publishRowEvent(workspaceId, incidentId, "incident", {
      op: "upsert",
      row: result.incident,
    });
    await publishStatusChange(actor, incidentId, recorded);
  }
  for (const id of outdated) {
    await publishRowEvent(workspaceId, incidentId, "approval", {
      op: "delete",
      id,
    });
  }
  if (requested) {
    await publishRowEvent(workspaceId, incidentId, "approval", {
      op: "upsert",
      row: requested,
    });
  }
  return result;
}

/**
 * Approves or rejects a request. People only, and the first decision counts. Approving changes
 * the status as that person: the timeline names them, and the agent that asked.
 */
export async function decideApproval(actor: Actor, input: unknown) {
  if (actor.type === "agent") {
    throw new Forbidden("Agents can't decide on requests: a person does.");
  }
  assertCan(actor, "incidents.write");
  const { approvalId, decision, note } = parse(decideApprovalSchema, input);
  const { workspaceId } = actor;

  const { approval, outcome } = await getDb().transaction(async (tx) => {
    // Its incident never changes, so this can be read before the lock.
    const { incidentId } = await mustFind(tx, actor, approvalId);
    const from = await incidentsData.lockIncidentStatus(
      tx,
      workspaceId,
      incidentId,
    );
    if (!from) throw new NotFound("Request");
    const approval = await mustFind(tx, actor, approvalId);
    if (approval.status !== "pending") throw decidedAlready(approval);

    const to = APPROVAL_TARGET[approval.action];
    if ((from === "resolved") === (to === "resolved")) {
      // As in changeIncidentStatus: left behind by a release without approvals. Committed,
      // so it stops waiting.
      await approvalsData.supersedePending(tx, workspaceId, incidentId);
      return { approval, outcome: "outdated" as const };
    }
    const decided = await approvalsData.decide(
      tx,
      workspaceId,
      approvalId,
      decision,
      actor.id,
      note,
    );
    if (!decided) throw decidedAlready(approval);
    if (decision === "rejected") return { approval, outcome: undefined };

    assertStatusChange(actor, from, to);
    await incidentsData.updateIncident(tx, workspaceId, incidentId, {
      status: to,
    });
    const recorded = await recordStatusChange(tx, actor, incidentId, {
      from,
      to,
      askedBy: approval.agentName,
    });
    return { approval, outcome: recorded };
  });

  const { incidentId } = approval;
  await publishRowEvent(workspaceId, incidentId, "approval", {
    op: "delete",
    id: approvalId,
  });
  if (outcome === "outdated") {
    throw decidedAlready({ ...approval, status: "superseded" });
  }
  if (outcome) {
    const incident = await incidentsData.findIncident(
      getDb(),
      workspaceId,
      incidentId,
    );
    if (incident) {
      await publishRowEvent(workspaceId, incidentId, "incident", {
        op: "upsert",
        row: incident,
      });
    }
    await publishStatusChange(actor, incidentId, outcome);
  }
  return approval;
}

/** What waits for a decision, and the latest ones made (the approvals page). */
export async function listApprovals(actor: Actor) {
  assertCan(actor, "incidents.read");
  const db = getDb();
  const [pending, decided, total] = await Promise.all([
    approvalsData.listPending(db, actor.workspaceId, MAX_PENDING),
    approvalsData.listDecided(db, actor.workspaceId, DECIDED_ROWS),
    approvalsData.countPending(db, actor.workspaceId),
  ]);
  return { pending, decided, total };
}

/** What waits on one incident: none or one. */
export async function listPendingApprovals(actor: Actor, input: unknown) {
  const incidentId = await readableIncident(actor, input);
  return approvalsData.listPending(
    getDb(),
    actor.workspaceId,
    MAX_PENDING,
    incidentId,
  );
}

/** The incident's last request and what became of it: how an agent learns the answer. */
export async function latestApproval(actor: Actor, input: unknown) {
  const incidentId = await readableIncident(actor, input);
  return approvalsData.findLatest(getDb(), actor.workspaceId, incidentId);
}

async function readableIncident(actor: Actor, input: unknown) {
  assertCan(actor, "incidents.read");
  const parsed = incidentIdSchema.safeParse(input);
  if (!parsed.success) throw new NotFound("Incident");
  const { incidentId } = parsed.data;
  if (
    !(await incidentsData.incidentExists(
      getDb(),
      actor.workspaceId,
      incidentId,
    ))
  ) {
    throw new NotFound("Incident");
  }
  return incidentId;
}

async function mustFind(
  db: Parameters<typeof approvalsData.findApproval>[0],
  actor: Actor,
  approvalId: string,
) {
  const row = await approvalsData.findApproval(
    db,
    actor.workspaceId,
    approvalId,
  );
  if (!row) throw new NotFound("Request");
  return row;
}

function decidedAlready({ status, decidedByName }: Approval) {
  return new Conflict(
    "approval_decided",
    status === "superseded"
      ? "This request is out of date: the incident was resolved or reopened meanwhile."
      : `${decidedByName ?? "Someone"} already ${status === "approved" ? "approved" : "rejected"} this request.`,
  );
}
