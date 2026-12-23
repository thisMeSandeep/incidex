import {
  getSessionUser,
  getWorkspaceContext,
  listPostmortemSuggestions,
  NotFound,
} from "@incidex/core";
import type { NextRequest } from "next/server";

// GET /api/w/<slug>/incidents/<id>/postmortem-suggestions: the postmortem page refetches the
// undecided suggestions here (step 6.5) when live updates may have been missed.
// proxy.ts skips /api/, so this checks the session itself and answers in JSON.
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]/postmortem-suggestions">,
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
    const suggestions = await listPostmortemSuggestions(actor, {
      incidentId: id,
    });
    return Response.json({ suggestions }, { headers: noStore });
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
