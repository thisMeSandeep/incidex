import { listApprovals } from "@incidex/core";
import { liveGet } from "@/lib/live-get";

// GET /api/w/<slug>/approvals: what waits for a person, and the latest decisions (step 7.1).
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/w/[slug]/approvals">,
) {
  const { slug } = await ctx.params;
  return liveGet(request, slug, listApprovals);
}
