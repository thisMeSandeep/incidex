import { getIncident } from "@incidex/core";
import { liveGet } from "@/lib/live-get";

// GET /api/w/<slug>/incidents/<id>: the incident's own fields (step U.5).
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]">,
) {
  const { slug, id } = await ctx.params;
  return liveGet(request, slug, async (actor) => ({
    incident: await getIncident(actor, { incidentId: id }),
  }));
}
