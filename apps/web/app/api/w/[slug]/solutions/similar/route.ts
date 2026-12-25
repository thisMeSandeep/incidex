import { similarSolutions } from "@incidex/core";
import { liveGet } from "@/lib/live-get";
import { readSolutionFilters } from "@/lib/solution-filters";

// GET /api/w/<slug>/solutions/similar?q=...: what the list's words do not find, by meaning. Apart
// from the list, because it waits for OpenRouter.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/w/[slug]/solutions/similar">,
) {
  const { slug } = await ctx.params;
  const { q, tags, writers } = readSolutionFilters(
    new URL(request.url).searchParams,
  );
  return liveGet(request, slug, async (actor) =>
    q
      ? similarSolutions(actor, { q, tags, writers })
      : { items: [], byMeaning: "used" },
  );
}
