import {
  addTimelineEvent,
  appOrigin,
  Conflict,
  CoreError,
  Forbidden,
  getSessionUser,
  getWorkspaceContext,
  listTimelineEvents,
  NotFound,
  ValidationFailed,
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

/** Far above the largest event (5,000 characters of text), far below anything harmful. */
const MAX_BODY_BYTES = 64 * 1024;

// POST /api/w/<slug>/incidents/<id>/timeline: adds one event, from the page's outbox (step
// 4.7), online or replayed after being offline. The browser chooses the event's id, so sending
// it again (an answer that never arrived) returns the saved event instead of adding another.
// JSON in and out, and a status the outbox can act on: 2xx done; 401, 403, 404, 409, 422
// need the person; anything else is worth sending again later.
export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]/timeline">,
) {
  const noStore = { "Cache-Control": "no-store" };
  const fail = (status: number, error: string, extra: object = {}) =>
    Response.json({ error, ...extra }, { status, headers: noStore });

  // Server actions check this themselves; a route handler must. A browser always sends Origin
  // on a POST from a page, and another site's page cannot set it to ours. JSON only, so a
  // plain cross-site form cannot post here at all.
  if (request.headers.get("origin") !== appOrigin()) {
    return fail(403, "This request did not come from an Incidex page.");
  }
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return fail(415, "Send JSON.");
  }
  const user = await getSessionUser(request.headers);
  if (!user) {
    return fail(401, "You are signed out. Sign in again, then try again.");
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES)
    return fail(413, "This event is too large.");
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    return fail(400, "Send JSON.");
  }

  const { slug, id } = await ctx.params;
  try {
    const { actor } = await getWorkspaceContext(user, slug);
    const event = await addTimelineEvent(actor, {
      ...(typeof input === "object" && input !== null ? input : {}),
      // From the address, not the body: the incident the page is on.
      incidentId: id,
    });
    return Response.json({ event }, { status: 201, headers: noStore });
  } catch (error) {
    if (error instanceof ValidationFailed) {
      return fail(422, error.message, { fieldErrors: error.fieldErrors });
    }
    if (error instanceof NotFound) {
      return fail(
        404,
        "This incident cannot be found: it may have been deleted, or you may no longer be a member.",
      );
    }
    if (error instanceof Forbidden) {
      return fail(
        403,
        "Your role no longer lets you add events here (an admin may have changed it). Copy the text if you need it.",
      );
    }
    if (error instanceof Conflict) return fail(409, error.message);
    if (error instanceof CoreError) return fail(503, error.message);
    throw error;
  }
}
