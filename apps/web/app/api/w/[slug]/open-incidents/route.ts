import {
  countOpenIncidents,
  getSessionUser,
  getWorkspaceContext,
  NotFound,
} from "@incidex/core";
import type { NextRequest } from "next/server";

// GET /api/w/<slug>/open-incidents: the number beside "Incidents" in the sidebar (step U.4). The
// sidebar is in the layout, which is not rendered again on navigation, so it asks here.
// proxy.ts skips /api/, so this checks the session itself and answers in JSON.
export async function GET(
  request: NextRequest,
  ctx: RouteContext<"/api/w/[slug]/open-incidents">,
) {
  const noStore = { "Cache-Control": "no-store" };
  const user = await getSessionUser(request.headers);
  if (!user) {
    return Response.json(
      { error: "signed-out" },
      { status: 401, headers: noStore },
    );
  }
  const { slug } = await ctx.params;
  try {
    const { actor } = await getWorkspaceContext(user, slug);
    const count = await countOpenIncidents(actor);
    return Response.json({ count }, { headers: noStore });
  } catch (error) {
    if (error instanceof NotFound) {
      return Response.json(
        { error: "not-found" },
        { status: 404, headers: noStore },
      );
    }
    throw error;
  }
}
