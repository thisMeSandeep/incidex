// Who may open a document, and what they may do with it (step 4.2).
//
// Connecting: the browser's first message for a document carries a token from the web app
// (`readTokenFor` checks the signature, the expiry and that it names this document), then
// `checkDocumentAccess` asks the database whether the login session is alive and what the
// person's role is now. Viewers get `readOnly`: Hocuspocus then drops every edit they send,
// whatever their client does. That is the real check; the read-only textarea is a courtesy.
//
// While connected: a socket can stay open all day, so every `intervalMs` the same database
// check runs again for each connection. A demotion or promotion closes the document with
// `role-changed` (the page reconnects and gets the new access); a removal, a deleted incident
// or an ended session closes it for good. Redis events (step 4.5) can make this instant; this
// check stays as the one that cannot be missed.
import type {
  Connection,
  Extension,
  Hocuspocus,
  onAuthenticatePayload,
} from "@hocuspocus/server";
import {
  checkDocumentAccess,
  type DocumentAccess,
  type DocumentClaims,
  NotFound,
  readTokenFor,
  Unauthenticated,
} from "@incidex/core";
import { DOCUMENT_REFUSALS } from "@incidex/shared";

/** What a connection carries after it is let in (Hocuspocus's `context`). */
export interface AccessContext {
  claims: DocumentClaims;
  access: DocumentAccess;
}

/**
 * The refusal Hocuspocus sends the client. The message is empty on purpose: Hocuspocus logs
 * a hook's error with its stack when it has a message, and a refusal is not a server fault.
 */
function refusal(reason: string): Error {
  return Object.assign(new Error(""), { reason });
}

/** The refusal reason for an error from the access check. */
function reasonFor(error: unknown): string {
  if (error instanceof Unauthenticated) return DOCUMENT_REFUSALS.signedOut;
  if (error instanceof NotFound) return DOCUMENT_REFUSALS.notFound;
  return DOCUMENT_REFUSALS.unavailable;
}

export class Authorization implements Extension {
  extensionName = "Authorization";

  private timer: ReturnType<typeof setInterval> | undefined;
  private checking = false;

  async onAuthenticate({
    token,
    documentName,
    connectionConfig,
  }: onAuthenticatePayload): Promise<AccessContext> {
    let claims: DocumentClaims;
    try {
      claims = readTokenFor(token, documentName);
    } catch {
      throw refusal(DOCUMENT_REFUSALS.invalidToken);
    }
    let access: DocumentAccess;
    try {
      access = await checkDocumentAccess(claims);
    } catch (error) {
      const reason = reasonFor(error);
      if (reason === DOCUMENT_REFUSALS.unavailable) {
        console.error(`Could not check access to ${documentName}:`, error);
      }
      throw refusal(reason);
    }
    connectionConfig.readOnly = access.readOnly;
    // Hocuspocus adds what this returns to the connection's context.
    return { claims, access };
  }

  /** Starts checking every open connection again, every `intervalMs`. */
  watch(instance: Hocuspocus, intervalMs: number): void {
    this.timer = setInterval(() => {
      // A slow database could make rounds overlap; the next one starts after this one ends.
      if (this.checking) return;
      this.checking = true;
      void this.checkAll(instance).finally(() => {
        this.checking = false;
      });
    }, intervalMs);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  private async checkAll(instance: Hocuspocus): Promise<void> {
    const connections = [...instance.documents.values()].flatMap((document) =>
      document.getConnections(),
    );
    let failures = 0;
    await Promise.all(
      connections.map(async (connection) => {
        const failed = await recheck(connection);
        if (failed) failures += 1;
      }),
    );
    if (failures > 0) {
      // Failing open: a database blip must not close everyone's notes, and edits made meanwhile
      // cannot be saved anyway until it is back. The next round asks again.
      console.error(
        `Could not recheck access for ${failures} of ${connections.length} connection(s); keeping them open until the next check.`,
      );
    }
  }
}

/**
 * Checks one connection again and closes it if its access changed. Returns true if the check
 * itself failed (database), in which case the connection is left as it is.
 */
async function recheck(connection: Connection): Promise<boolean> {
  const context = connection.context as Partial<AccessContext>;
  if (!context.claims || !context.access) return false;
  let now: DocumentAccess;
  try {
    now = await checkDocumentAccess(context.claims);
  } catch (error) {
    const reason = reasonFor(error);
    if (reason === DOCUMENT_REFUSALS.unavailable) return true;
    connection.close({ code: 4403, reason });
    return false;
  }
  if (now.readOnly !== context.access.readOnly) {
    // Stop its edits at once, then tell the client to reconnect for its new access.
    connection.readOnly = true;
    connection.close({ code: 4403, reason: DOCUMENT_REFUSALS.roleChanged });
  }
  return false;
}
