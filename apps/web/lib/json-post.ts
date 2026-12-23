import { appOrigin, getSessionUser, type SessionUser } from "@incidex/core";

const NO_STORE = { "Cache-Control": "no-store" };

/** A JSON answer that no cache keeps. */
export function answer(status: number, body: object): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

/**
 * The checks every POST route handler makes before it reads anything (CLAUDE.md, server
 * actions), in one place so no route forgets one. Returns who is asking and what they sent,
 * or the refusal to send back.
 *
 * Server actions check the origin themselves; a route handler must. A browser always sends
 * Origin on a POST from a page, and another site's page cannot set it to ours. JSON only, so a
 * plain cross-site form cannot post here at all.
 */
export async function readJsonPost(
  request: Request,
  { maxLength, tooLarge }: { maxLength: number; tooLarge: string },
): Promise<
  { user: SessionUser; input: object } | { refused: Response; user?: undefined }
> {
  const refuse = (status: number, error: string) => ({
    refused: answer(status, { error }),
  });
  if (request.headers.get("origin") !== appOrigin()) {
    return refuse(403, "This request did not come from an Incidex page.");
  }
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return refuse(415, "Send JSON.");
  }
  const user = await getSessionUser(request.headers);
  if (!user) {
    return refuse(401, "You are signed out. Sign in again, then try again.");
  }
  const text = await request.text();
  if (text.length > maxLength) return refuse(413, tooLarge);
  try {
    const input: unknown = JSON.parse(text);
    return {
      user,
      input: typeof input === "object" && input !== null ? input : {},
    };
  } catch {
    return refuse(400, "Send JSON.");
  }
}
