import {
  addTimelineEvent,
  Conflict,
  CoreError,
  Forbidden,
  getWorkspaceContext,
  listTimelineEvents,
  NotFound,
  ValidationFailed,
} from "@incidex/core";
import type { NextRequest } from "next/server";
import { answer, readJsonPost } from "@/lib/json-post";
import { liveGet } from "@/lib/live-get";

// GET /api/w/<slug>/incidents/<id>/timeline (step 4.5).
export async function GET(
  request: Request,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]/timeline">,
) {
  const { slug, id } = await ctx.params;
  return liveGet(request, slug, async (actor) => ({
    events: await listTimelineEvents(actor, { incidentId: id }),
  }));
}

/** Far above the largest event (5,000 characters of text), far below anything harmful. */
const MAX_BODY_LENGTH = 64 * 1024;

// POST /api/w/<slug>/incidents/<id>/timeline: adds one event, from the page's outbox (step
// 4.7), online or replayed after being offline. The browser chooses the event's id, so sending
// it again (an answer that never arrived) returns the saved event instead of adding another.
// JSON in and out, and a status the outbox can act on: 2xx done; 401, 403, 404, 409, 422
// need the person; anything else is worth sending again later.
export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]/timeline">,
) {
  const posted = await readJsonPost(request, {
    maxLength: MAX_BODY_LENGTH,
    tooLarge: "This event is too large.",
  });
  if (!posted.user) return posted.refused;
  const fail = (status: number, error: string, extra: object = {}) =>
    answer(status, { error, ...extra });

  const { slug, id } = await ctx.params;
  try {
    const { actor } = await getWorkspaceContext(posted.user, slug);
    const event = await addTimelineEvent(actor, {
      ...posted.input,
      // From the address, not the body: the incident the page is on.
      incidentId: id,
    });
    return answer(201, { event });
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
