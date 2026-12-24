import { listActionItems } from "@incidex/core";
import { liveGet } from "@/lib/live-get";

// GET /api/w/<slug>/incidents/<id>/action-items (step U.5).
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]/action-items">,
) {
  const { slug, id } = await ctx.params;
  return liveGet(request, slug, async (actor) => ({
    items: await listActionItems(actor, { incidentId: id }),
  }));
}
