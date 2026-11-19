import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

// /verify-email: confirmation links land there, often in a browser with no session.
const PUBLIC_PATHS = new Set(["/", "/sign-in", "/sign-up", "/verify-email"]);
// Invite links are opened by people who may not have an account yet.
const PUBLIC_PREFIXES = ["/invite/"];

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
  const isPublic =
    PUBLIC_PATHS.has(pathname) ||
    PUBLIC_PREFIXES.some((p) => pathname.startsWith(p));
  if (!isPublic && !getSessionCookie(request)) {
    const signIn = new URL("/sign-in", request.url);
    signIn.searchParams.set("next", pathname);
    return NextResponse.redirect(signIn);
  }
  return NextResponse.next();
}

export const config = {
  // Everything except the auth API, Next.js internals and files with an extension.
  matcher: ["/((?!api/|_next/|.*\\..*).*)"],
};
