import { countOpenIncidents } from "@incidex/core";
import { liveGet } from "@/lib/live-get";

// GET /api/w/<slug>/open-incidents: the number beside "Incidents" in the sidebar (step U.4). The
// sidebar is in the layout, which is not rendered again on navigation, so it asks here.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/w/[slug]/open-incidents">,
) {
  const { slug } = await ctx.params;
  return liveGet(request, slug, async (actor) => ({
    count: await countOpenIncidents(actor),
  }));
}
