// Document tokens (step 4.2): what a browser shows the realtime server to open one document.
//
// A browser cannot send headers with a WebSocket, so the web app, which can read the session
// cookie, signs a short note: "this user, in this login session, may ask for this document,
// until <time>". The realtime server checks the signature, then asks the database whether the
// session still exists and what the person's role is now. The role is not in the token, so
// a token never grants more than the database allows at that moment.
//
// Format: `v1.<payload>.<signature>`, base64url, HMAC-SHA256 over `v1.<payload>` with
// REALTIME_TOKEN_SECRET. No JWT library: one algorithm, fixed in code, so there is no `alg`
// header to trick.
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { realtimeEnv } from "../env";

/** How long a token may wait before it is used. A connection outlives it; a reconnect asks again. */
export const DOCUMENT_TOKEN_TTL_SECONDS = 60;

const VERSION = "v1";

/** Longer than any token we sign; anything bigger is refused before it is decoded. */
const MAX_LENGTH = 1_024;

export interface DocumentClaims {
  /** The document name, exactly as the client must ask for it. */
  document: string;
  userId: string;
  sessionId: string;
  /** Seconds since 1970. */
  expiresAt: number;
}

const claimsSchema = z.object({
  d: z.string(),
  u: z.uuid(),
  s: z.uuid(),
  e: z.number().int(),
});

function sign(body: string): Buffer {
  return createHmac("sha256", realtimeEnv().REALTIME_TOKEN_SECRET)
    .update(body)
    .digest();
}

export function signDocumentToken(claims: DocumentClaims): string {
  const payload = Buffer.from(
    JSON.stringify({
      d: claims.document,
      u: claims.userId,
      s: claims.sessionId,
      e: claims.expiresAt,
    }),
  ).toString("base64url");
  const body = `${VERSION}.${payload}`;
  return `${body}.${sign(body).toString("base64url")}`;
}

/**
 * The claims of a token this server signed, or `undefined` if it is malformed, signed with
 * another secret, changed, or expired at `now` (seconds). Says nothing about why: the caller
 * only needs to know whether to trust it.
 */
export function readDocumentToken(
  token: string,
  now: number,
): DocumentClaims | undefined {
  if (token.length > MAX_LENGTH) return undefined;
  const [version, payload, signature, extra] = token.split(".");
  if (version !== VERSION || !payload || !signature || extra !== undefined) {
    return undefined;
  }
  const expected = sign(`${version}.${payload}`);
  const given = Buffer.from(signature, "base64url");
  // Compared in constant time, so the time taken does not reveal how much of it was right.
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return undefined;
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
  const parsed = claimsSchema.safeParse(decoded);
  if (!parsed.success || parsed.data.e <= now) return undefined;
  const { d, u, s, e } = parsed.data;
  return { document: d, userId: u, sessionId: s, expiresAt: e };
}
