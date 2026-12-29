// What goes with every change of status, whoever makes it (updateIncident, or a person
// approving an agent's request, step 7.1): a timeline event, and the end of requests that no
// longer make sense. The caller holds the lock on the incident's row and has checked the move.
import type { Executor } from "@incidex/db";
import type { IncidentStatus } from "@incidex/shared";
import { type Actor, authorColumns } from "../actor";
import * as approvalsData from "../approvals/data";
import { getDb } from "../db";
import { publishRowEvent } from "../events/service";
import * as timelineData from "../timeline-events/data";

export interface StatusChange {
  eventId: string;
  /** Requests that were waiting, and are now superseded. */
  supersededIds: string[];
}

export async function recordStatusChange(
  tx: Executor,
  actor: Actor,
  incidentId: string,
  {
    from,
    to,
    askedBy,
  }: { from: IncidentStatus; to: IncidentStatus; askedBy?: string },
): Promise<StatusChange> {
  const { id: eventId } = await timelineData.insertTimelineEvent(tx, {
    workspaceId: actor.workspaceId,
    incidentId,
    occurredAt: new Date(),
    eventType: "action",
    body: `Status changed from ${from} to ${to}${askedBy ? `, as ${askedBy} asked` : ""}.`,
    ...authorColumns(actor),
  });
  // Resolving answers a request to resolve, and reopening one to reopen. Left waiting, it could
  // be approved much later, for a state of the incident that nobody asked about.
  const crossed = (from === "resolved") !== (to === "resolved");
  const supersededIds = crossed
    ? await approvalsData.supersedePending(tx, actor.workspaceId, incidentId)
    : [];
  return { eventId, supersededIds };
}

/** Tells open pages. After the commit. */
export async function publishStatusChange(
  { workspaceId }: Actor,
  incidentId: string,
  { eventId, supersededIds }: StatusChange,
): Promise<void> {
  const event = await timelineData.findTimelineEvent(
    getDb(),
    workspaceId,
    eventId,
  );
  if (event) {
    await publishRowEvent(workspaceId, incidentId, "timelineEvent", {
      op: "upsert",
      row: event,
    });
  }
  for (const id of supersededIds) {
    await publishRowEvent(workspaceId, incidentId, "approval", {
      op: "delete",
      id,
    });
  }
}
