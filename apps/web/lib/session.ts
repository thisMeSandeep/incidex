import { getSessionUser, type SessionUser } from "@incidex/core";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

/**
 * The logged-in user, or a redirect to the log-in page. This is the real check: the session
 * is looked up in the database.
 *
 * - Call it inside a <Suspense> boundary (it reads the request).
 * - Call it in every page, not only the layout: a layout is not re-rendered when you
 *   navigate between its pages, so a layout-only check would run once.
 * - cache() makes repeated calls in one request (layout + page) share one database lookup.
 */
export const requireUser = cache(async (): Promise<SessionUser> => {
  const user = await getSessionUser(await headers());
  if (!user) redirect("/sign-in");
  return user;
});
