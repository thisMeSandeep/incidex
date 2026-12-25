import { listIncidentsPage } from "@incidex/core";
import { listInput } from "@/lib/incident-filters";
import { liveGet } from "@/lib/live-get";

// GET /api/w/<slug>/incidents?...: a page of the incident list, with the list page's own query.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/w/[slug]/incidents">,
) {
  const { slug } = await ctx.params;
  const input = listInput(new URL(request.url).searchParams);
  return liveGet(request, slug, async (actor) => ({
    ...(await listIncidentsPage(actor, input)),
    at: Date.now(),
  }));
}
