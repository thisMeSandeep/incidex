import { type Actor, getIncident, NotFound } from "@incidex/core";

/** An incident a solution can be linked to, as the picker shows it. */
export interface IncidentOption {
  id: string;
  title: string;
}

/**
 * The incident a link asks for (`?incident=<id>`). An id that is not this workspace's incident is
 * reported, not linked.
 */
export async function linkedIncident(
  actor: Actor,
  wanted: string | undefined,
): Promise<{ linked?: IncidentOption; missing: boolean }> {
  if (!wanted) return { missing: false };
  try {
    const { id, title } = await getIncident(actor, { incidentId: wanted });
    return { linked: { id, title }, missing: false };
  } catch (error) {
    if (error instanceof NotFound) return { missing: true };
    throw error;
  }
}
