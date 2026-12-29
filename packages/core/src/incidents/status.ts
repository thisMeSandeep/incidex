// The incident status state machine (docs/06-data-model.md §3.1). The enum lists the values a
// status can have; this decides which moves are allowed, and who may make them.
import { type IncidentStatus, STATUS_TRANSITIONS } from "@incidex/shared";
import type { Actor } from "../actor";
import { Conflict, Forbidden } from "../errors";

/**
 * Throws unless `actor` may move an incident from `from` to `to`. `from` must be read from
 * the locked row, never from the caller's screen, so a stale page cannot make an illegal move.
 * The messages say what is allowed instead, for people and agents alike.
 */
export function assertStatusChange(
  actor: Actor,
  from: IncidentStatus,
  to: IncidentStatus,
): void {
  // Sending the current status again (a double click, an agent retrying) changes nothing.
  if (from === to) return;

  // People decide when an incident is over, and when it is not over after all. An agent asks
  // for it through changeIncidentStatus (approvals/service.ts, step 7.1), which never gets here.
  if (actor.type === "agent" && to === "resolved") {
    throw new Forbidden(
      "Agents can't resolve incidents. Set the status to mitigated and ask a person to resolve it.",
    );
  }
  if (actor.type === "agent" && from === "resolved") {
    throw new Forbidden(
      "Agents can't reopen a resolved incident. Add a timeline event or finding and ask a person to reopen it.",
    );
  }

  const allowed = STATUS_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw new Conflict(
      "status_transition",
      from === "resolved"
        ? `This incident is resolved. To work on it again, reopen it as investigating first.`
        : `An incident can't go from ${from} to ${to}. From ${from} it can go to: ${allowed.join(", ")}.`,
    );
  }
}
