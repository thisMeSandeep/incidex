import { incidentSuggestions } from "@incidex/core";
import { liveGet } from "@/lib/live-get";

// GET /api/w/<slug>/incidents/<id>/suggestions: similar incidents and fixes to try (step 5.5).
// The page also asks when told they changed (the incident was embedded, a fix was marked used),
// and every 10 s while they are still pending.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]/suggestions">,
) {
  const { slug, id } = await ctx.params;
  return liveGet(request, slug, async (actor) => ({
    suggestions: await incidentSuggestions(actor, { incidentId: id }),
  }));
}
