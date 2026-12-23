import {
  CoreError,
  extractTimeline,
  Forbidden,
  getWorkspaceContext,
  NotFound,
  TooManyRequests,
  ValidationFailed,
} from "@incidex/core";
import type { NextRequest } from "next/server";
import { answer, readJsonPost } from "@/lib/json-post";

/** Room for the longest text core accepts, escaped as JSON; core gives the precise message. */
const MAX_BODY_LENGTH = 400_000;

// POST /api/w/<slug>/incidents/<id>/extract: proposed timeline events from pasted text (step
// 6.2). Saves nothing. Takes up to 90 s, which is why it is not a server action: a page runs
// its actions one at a time, so a status change (or a new token for the notes) would wait
// behind it. A plain request can also be cancelled, and that stops the model call.
export async function POST(
  request: NextRequest,
  ctx: RouteContext<"/api/w/[slug]/incidents/[id]/extract">,
) {
  const posted = await readJsonPost(request, {
    maxLength: MAX_BODY_LENGTH,
    tooLarge: "This text is too long. Paste a shorter part.",
  });
  if (!posted.user) return posted.refused;

  const { slug, id } = await ctx.params;
  try {
    const { actor } = await getWorkspaceContext(posted.user, slug);
    const proposals = await extractTimeline(
      actor,
      // From the address, not the body: the incident the page is on.
      { ...posted.input, incidentId: id },
      request.signal,
    );
    return answer(200, { proposals });
  } catch (error) {
    if (error instanceof ValidationFailed) {
      return answer(422, { error: error.message });
    }
    if (error instanceof NotFound) {
      return answer(404, {
        error:
          "This incident cannot be found: it may have been deleted, or you may no longer be a member.",
      });
    }
    if (error instanceof Forbidden) {
      return answer(403, {
        error:
          "Your role no longer lets you add events here (an admin may have changed it).",
      });
    }
    if (error instanceof TooManyRequests) {
      return answer(429, { error: error.message });
    }
    if (error instanceof CoreError)
      return answer(503, { error: error.message });
    throw error;
  }
}
