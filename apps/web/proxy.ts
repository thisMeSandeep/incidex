import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

const PUBLIC_PATHS = new Set(["/", "/sign-in", "/sign-up"]);

/**
 * Optimistic check: a visitor with no session cookie at all is sent to log in before any
 * page work. It only looks at whether the cookie exists, never at the database, so a stale
 * cookie still gets through; the protected layout's requireUser() is the real check.
 *
 * Signed-in visitors are deliberately not redirected away from /sign-in here: with a stale
 * cookie that would loop (/home → /sign-in → /home ...).
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!PUBLIC_PATHS.has(pathname) && !getSessionCookie(request)) {
    return NextResponse.redirect(new URL("/sign-in", request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Everything except the auth API, Next.js internals and files with an extension.
  matcher: ["/((?!api/|_next/|.*\\..*).*)"],
};
