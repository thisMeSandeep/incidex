import { listIncidentSolutions } from "@incidex/core";
import { liveGet } from "@/lib/live-get";

// GET /api/w/<slug>/incidents/<id>/solutions: the solutions linked to this incident (step 5.1).
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]/solutions">,
) {
  const { slug, id } = await ctx.params;
  return liveGet(request, slug, async (actor) => ({
    solutions: await listIncidentSolutions(actor, { incidentId: id }),
  }));
}
