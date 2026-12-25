import { listSolutionsPage } from "@incidex/core";
import { liveGet } from "@/lib/live-get";
import { solutionListInput } from "@/lib/solution-filters";

// GET /api/w/<slug>/solutions?...: a page of the list, with the list page's own query.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/w/[slug]/solutions">,
) {
  const { slug } = await ctx.params;
  const input = solutionListInput(new URL(request.url).searchParams);
  return liveGet(request, slug, async (actor) => ({
    ...(await listSolutionsPage(actor, input)),
    at: Date.now(),
  }));
}
