import { getSolution } from "@incidex/core";
import { liveGet } from "@/lib/live-get";

// GET /api/w/<slug>/solutions/<id>: its open page asks whether someone changed or deleted it.
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/w/[slug]/solutions/[id]">,
) {
  const { slug, id } = await ctx.params;
  return liveGet(request, slug, async (actor) => ({
    solution: await getSolution(actor, { solutionId: id }),
  }));
}
