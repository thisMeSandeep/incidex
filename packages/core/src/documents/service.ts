// Shared documents: the stored Yjs state of an incident's notes (step 4.1) and postmortem
// (step 6.3), and who may open them (step 4.2).
//
// loadDocument and storeDocument are system services without an actor, like checkHealth.
// apps/realtime loads a document when the first person opens it, and saves it a few seconds
// after each change, also after everyone has left, so at save time there is nobody to check.
// Who may open a document is decided before that, when each person connects: the web app
// issues a token (issueDocumentToken), and the realtime server checks it (readDocumentToken)
// and asks the database (checkDocumentAccess), again every minute while the socket is open.
import {
  type DocumentRef,
  documentName,
  documentTokenSchema,
  incidentIdSchema,
  parseDocumentName,
} from "@incidex/shared";
import { type Actor, assertCan, can } from "../actor";
import { getDb } from "../db";
import { Forbidden, NotFound, Unauthenticated } from "../errors";
import { incidentExists } from "../incidents/data";
import { parse } from "../validate";
import {
  findDocument,
  findDocumentAccess,
  findDocumentStatus,
  upsertDocument,
} from "./data";
import {
  DOCUMENT_TOKEN_TTL_SECONDS,
  type DocumentClaims,
  readDocumentToken,
  signDocumentToken,
} from "./token";

export type { DocumentClaims } from "./token";

function refFrom(name: string) {
  const ref = parseDocumentName(name);
  if (!ref) throw new NotFound("Document");
  return ref;
}

/**
 * The stored state of the document `name`, or `null` if it was never saved.
 * Throws `NotFound` for a name that is not a document name, or an incident that does not
 * exist in the workspace the name gives. Database errors are thrown as they are.
 */
export async function loadDocument(name: string): Promise<Uint8Array | null> {
  const row = await findDocument(getDb(), refFrom(name));
  if (!row) throw new NotFound("Incident");
  return row.state;
}

/**
 * Saves the whole state of the document `name` (`Y.encodeStateAsUpdate`, never text: a
 * document rebuilt from text has new ids, and a client holding the old ones would merge both
 * copies, doubling the text). Throws `NotFound` if the incident is gone, which no retry can
 * fix; other database errors are thrown as they are, and a retry may fix them.
 */
export async function storeDocument(
  name: string,
  state: Uint8Array,
): Promise<void> {
  const ref = refFrom(name);
  try {
    await upsertDocument(getDb(), ref, state);
  } catch (error) {
    if (isIncidentGone(error)) throw new NotFound("Incident");
    throw error;
  }
}

/** Postgres error 23503 on the incident key. Drizzle wraps the pg error in `cause`. */
function isIncidentGone(error: unknown): boolean {
  const pg = (error as { cause?: { code?: string; constraint?: string } })
    .cause;
  return pg?.code === "23503" && pg.constraint === "documents_incident_fkey";
}

// --- Access (step 4.2) -----------------------------------------------------------------------

const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * A token that lets this person open one of the incident's shared documents for the next
 * minute, from the login session `sessionId` (the session the request came with, never from
 * input). Throws `NotFound` for an incident outside the actor's workspace, and `Forbidden`
 * for agents: they write rows through MCP, never into Yjs (CLAUDE.md rule 6).
 */
export async function issueDocumentToken(
  actor: Actor,
  sessionId: string,
  input: unknown,
): Promise<{ token: string; documentName: string }> {
  if (actor.type === "agent") {
    throw new Forbidden(
      "Agents can't open shared documents. Add timeline events or findings instead.",
    );
  }
  const { incidentId, kind } = parse(documentTokenSchema, input);
  assertCan(actor, "incidents.read");
  if (!(await incidentExists(getDb(), actor.workspaceId, incidentId))) {
    throw new NotFound("Incident");
  }
  const name = documentName({
    workspaceId: actor.workspaceId,
    incidentId,
    kind,
  });
  const token = signDocumentToken({
    document: name,
    userId: actor.id,
    sessionId,
    expiresAt: nowSeconds() + DOCUMENT_TOKEN_TTL_SECONDS,
  });
  return { token, documentName: name };
}

/**
 * What the token says, if it is genuine, unexpired and for the document `name`. Throws
 * `Unauthenticated` otherwise (no reason given: changed, expired and misdirected tokens are
 * all "ask the web app for a new one").
 */
export function readTokenFor(token: string, name: string): DocumentClaims {
  const claims = readDocumentToken(token, nowSeconds());
  if (!claims || claims.document !== name) {
    throw new Unauthenticated("Invalid or expired document token");
  }
  return claims;
}

export interface DocumentAccess {
  actor: Actor;
  /**
   * Viewers read; admins and responders also write. Nobody writes a postmortem while the
   * incident is not resolved.
   */
  readOnly: boolean;
  /** The person's name, shown on their cursor (step 4.3). */
  name: string;
}

/**
 * What the person behind these claims may do with the document now. The database decides,
 * not the token: called at connect and again while the socket is open, so a demotion, removal
 * or logout shows up within a minute. Throws `Unauthenticated` if the login session ended,
 * `NotFound` if the person is not a member or the incident is gone (the same answer as for
 * another workspace). Database errors are thrown as they are.
 */
export async function checkDocumentAccess(
  claims: DocumentClaims,
): Promise<DocumentAccess> {
  const ref: DocumentRef | undefined = parseDocumentName(claims.document);
  if (!ref) throw new NotFound("Document");
  const access = await findDocumentAccess(getDb(), ref, claims);
  if (!access.signedIn) {
    throw new Unauthenticated("Your session ended. Sign in again.");
  }
  if (!access.role || !access.incidentStatus) throw new NotFound("Incident");
  const actor: Actor = {
    type: "human",
    id: claims.userId,
    workspaceId: ref.workspaceId,
    role: access.role,
  };
  if (!can(actor, "incidents.read")) throw new NotFound("Incident");
  // Both documents are part of the incident: whoever may edit it may edit them. The postmortem
  // opens for writing when the incident is resolved, and closes again if it is reopened: what
  // it says about the end is then no longer true (step 6.3).
  const open =
    ref.kind !== "postmortem" || access.incidentStatus === "resolved";
  return {
    actor,
    readOnly: !open || !can(actor, "incidents.write"),
    name: access.name ?? "",
  };
}

// --- Postmortem (step 6.3) ---------------------------------------------------------------------

/**
 * `unavailable`: the incident is not resolved and nothing was written; `open`: resolved;
 * `locked`: written after an earlier resolution, and the incident was reopened since, so it is
 * read-only until the incident is resolved again.
 */
export type PostmortemState = "unavailable" | "open" | "locked";

/** Whether the incident's postmortem can be opened, for the pages that link to it or show it. */
export async function postmortemState(
  actor: Actor,
  input: unknown,
): Promise<PostmortemState> {
  assertCan(actor, "incidents.read");
  const parsed = incidentIdSchema.safeParse(input);
  if (!parsed.success) throw new NotFound("Incident");
  const row = await findDocumentStatus(getDb(), {
    workspaceId: actor.workspaceId,
    incidentId: parsed.data.incidentId,
    kind: "postmortem",
  });
  if (!row) throw new NotFound("Incident");
  if (row.incidentStatus === "resolved") return "open";
  return row.saved ? "locked" : "unavailable";
}
