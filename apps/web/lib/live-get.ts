import {
  type Actor,
  getSessionUser,
  getWorkspaceContext,
  NotFound,
} from "@incidex/core";

/**
 * Answers a GET that an open page repeats to catch up on live changes (steps 4.5, 5.1, 5.5, 6.5,
 * U.5): when it (re)connects, on focus, and when the realtime server says "resync". proxy.ts
 * skips /api/, so this checks the session itself and answers in JSON instead of redirecting.
 */
export async function liveGet(
  request: Request,
  slug: string,
  read: (actor: Actor) => Promise<object>,
): Promise<Response> {
  const answer = (status: number, body: object) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  const user = await getSessionUser(request.headers);
  if (!user) return answer(401, { error: "signed-out" });
  try {
    const { actor } = await getWorkspaceContext(user, slug);
    return answer(200, await read(actor));
  } catch (error) {
    // Not a member, another workspace's incident, a deleted one: the same answer for all.
    if (error instanceof NotFound) return answer(404, { error: "not-found" });
    throw error;
  }
}
