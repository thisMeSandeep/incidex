import {
  getSessionUser,
  getWorkspaceContext,
  NotFound,
  type SessionUser,
} from "@incidex/core";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";

/**
 * The logged-in user, or a redirect to the log-in page. This is the real check: the session
 * is looked up in the database.
 *
 * - Call it inside a <Suspense> boundary (it reads the request).
 * - Call it in every page and server action, not only the layout: a layout is not
 *   re-rendered when you navigate between its pages, so a layout-only check would run once.
 * - cache() makes repeated calls in one request (layout + page) share one database lookup.
 */
export const requireUser = cache(async (): Promise<SessionUser> => {
  const user = await getSessionUser(await headers());
  if (!user) redirect("/sign-in");
  return user;
});

/**
 * The user, the workspace behind `/w/<slug>` and the actor for this request. Not a member
 * (or no such workspace) → 404, the same answer either way.
 */
export const requireWorkspace = cache(async (slug: string) => {
  const user = await requireUser();
  try {
    const context = await getWorkspaceContext(user, slug);
    return { user, ...context };
  } catch (error) {
    if (error instanceof NotFound) notFound();
    throw error;
  }
});

/**
 * The actor for a server action posted from a workspace page. The slug comes from the form,
 * but membership and role come from the session and the database, never from the form.
 */
export async function requireActorFromForm(formData: FormData) {
  const { actor } = await requireWorkspace(String(formData.get("slug") ?? ""));
  return actor;
}
