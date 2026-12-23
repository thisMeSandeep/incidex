"use server";

import {
  getSessionUser,
  getWorkspaceContext,
  issueDocumentToken,
  NotFound,
  ValidationFailed,
} from "@incidex/core";
import { DOCUMENT_REFUSALS } from "@incidex/shared";
import { headers } from "next/headers";
import type { DocumentTokenState } from "@/lib/action-state";

/**
 * A one-minute token to open the incident's shared notes or postmortem on the realtime server.
 * The page calls this before every connection attempt. Membership, role and the incident are
 * checked from the session cookie, never taken from the arguments.
 *
 * Signed out is an answer, not a redirect: this runs in the background while someone may be
 * typing, and the page keeps their text on screen and shows a sign-in link instead.
 */
export async function issueDocumentTokenAction(
  slug: string,
  incidentId: string,
  kind: string,
): Promise<DocumentTokenState> {
  const user = await getSessionUser(await headers());
  if (!user) return { refused: DOCUMENT_REFUSALS.signedOut };
  try {
    const { actor } = await getWorkspaceContext(user, String(slug));
    const { token } = await issueDocumentToken(actor, user.sessionId, {
      incidentId,
      kind,
    });
    return { token };
  } catch (error) {
    // Not a member (any more), no such incident, or a mangled id: the same answer, as on
    // every page.
    if (error instanceof NotFound || error instanceof ValidationFailed)
      return { refused: DOCUMENT_REFUSALS.notFound };
    throw error;
  }
}
