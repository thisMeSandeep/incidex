import {
  getSessionUser,
  getWorkspaceContext,
  listTimelineEvents,
  NotFound,
} from "@incidex/core";
import type { NextRequest } from "next/server";

// GET /api/w/<slug>/incidents/<id>/timeline: the incident page refetches its timeline here
// (step 4.5) when live updates may have been missed: after (re)connecting, on focus, and when
// the realtime server says "resync". proxy.ts skips /api/, so this checks the session itself
// and answers in JSON instead of redirecting.
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]/timeline">,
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
    const events = await listTimelineEvents(actor, { incidentId: id });
    return Response.json({ events }, { headers: noStore });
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
