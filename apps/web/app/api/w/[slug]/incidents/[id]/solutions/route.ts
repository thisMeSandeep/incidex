import {
  getSessionUser,
  getWorkspaceContext,
  listIncidentSolutions,
  NotFound,
} from "@incidex/core";
import type { NextRequest } from "next/server";

// GET /api/w/<slug>/incidents/<id>/solutions: the incident page refetches the solutions linked
// to this incident here (step 5.1) when live updates may have been missed, like the timeline.
// proxy.ts skips /api/, so this checks the session itself and answers in JSON.
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]/solutions">,
) {
  const noStore = { "Cache-Control": "no-store" };
  const user = await getSessionUser(request.headers);
  if (!user) {
    return Response.json(
      { error: "signed-out" },
      { status: 401, headers: noStore },
    );
  }
  const { slug, id } = await ctx.params;
  try {
    const { actor } = await getWorkspaceContext(user, slug);
    const solutions = await listIncidentSolutions(actor, { incidentId: id });
    return Response.json({ solutions }, { headers: noStore });
  } catch (error) {
    // Not a member, another workspace's incident, a deleted one: the same answer for all.
    if (error instanceof NotFound) {
      return Response.json(
        { error: "not-found" },
        { status: 404, headers: noStore },
      );
    }
    throw error;
  }
}
