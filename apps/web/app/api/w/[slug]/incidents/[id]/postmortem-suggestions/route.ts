import { listPostmortemSuggestions } from "@incidex/core";
import { liveGet } from "@/lib/live-get";

// GET /api/w/<slug>/incidents/<id>/postmortem-suggestions: the undecided suggestions (step 6.5).
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]/postmortem-suggestions">,
) {
  const { slug, id } = await ctx.params;
  return liveGet(request, slug, async (actor) => ({
    suggestions: await listPostmortemSuggestions(actor, { incidentId: id }),
  }));
}
