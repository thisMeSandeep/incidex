// Shared documents (step 4.1): the stored Yjs state of an incident's notes.
//
// System services without an actor, like checkHealth. apps/realtime loads a document when the
// first person opens it, and saves it a few seconds after each change, also after everyone
// has left, so at save time there is nobody to check. Who may open a document is decided
// when they connect (step 4.2), before the realtime server loads it for them.
import { parseDocumentName } from "@incidex/shared";
import { getDb } from "../db";
import { NotFound } from "../errors";
import { findDocument, upsertDocument } from "./data";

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
