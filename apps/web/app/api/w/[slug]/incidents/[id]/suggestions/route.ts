import {
  getSessionUser,
  getWorkspaceContext,
  incidentSuggestions,
  NotFound,
} from "@incidex/core";
import type { NextRequest } from "next/server";

// GET /api/w/<slug>/incidents/<id>/suggestions: similar incidents and fixes to try (step 5.5).
// The incident page fetches them here when told they changed (the incident was embedded, a fix
// was marked used), after a reconnect, on focus, and every 10 s while they are still pending.
// proxy.ts skips /api/, so this checks the session itself and answers in JSON.
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]/suggestions">,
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
    const suggestions = await incidentSuggestions(actor, { incidentId: id });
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
