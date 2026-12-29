import { listPendingApprovals } from "@incidex/core";
import { liveGet } from "@/lib/live-get";

// GET /api/w/<slug>/incidents/<id>/approvals: the request waiting on this incident (step 7.1).
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]/approvals">,
) {
  const { slug, id } = await ctx.params;
  return liveGet(request, slug, async (actor) => ({
    approvals: await listPendingApprovals(actor, { incidentId: id }),
  }));
}
