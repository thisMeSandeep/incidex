import {
  type Actor,
  getIncident,
  listIncidents,
  NotFound,
} from "@incidex/core";

/** An incident a solution can be linked to, as the select shows it. */
export interface IncidentOption {
  id: string;
  title: string;
}

/**
 * The incidents the select offers: the 100 newest, plus the one in the link if it is older.
 * An id that is not this workspace's incident is reported, not linked.
 */
export async function incidentChoices(
  actor: Actor,
  wanted: string | undefined,
): Promise<{
  incidents: IncidentOption[];
  linked?: string;
  missing: boolean;
}> {
  const { items } = await listIncidents(actor, { limit: 100 });
  const incidents: IncidentOption[] = items.map(({ id, title }) => ({
    id,
    title,
  }));
  if (!wanted) return { incidents, missing: false };
  if (incidents.some((i) => i.id === wanted)) {
    return { incidents, linked: wanted, missing: false };
  }
  try {
    const { id, title } = await getIncident(actor, { incidentId: wanted });
    return {
      incidents: [{ id, title }, ...incidents],
      linked: id,
      missing: false,
    };
  } catch (error) {
    if (error instanceof NotFound) return { incidents, missing: true };
    throw error;
  }
}
