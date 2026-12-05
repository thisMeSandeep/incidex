// Loads documents from Postgres and saves them back, through core (step 4.1).
//
// Hocuspocus calls onStoreDocument 2 s after the last change (at least every 10 s while people
// keep typing), and at once when the last person leaves. If that save fails, Hocuspocus logs
// it and does not try again, and the next time the document is unloaded its unsaved changes
// are gone. So this extension retries a failed save until it works, and keeps the document in
// memory meanwhile. Only a missing incident stops it: there is nowhere left to save to.
import type {
  beforeUnloadDocumentPayload,
  Extension,
  onLoadDocumentPayload,
  onStoreDocumentPayload,
} from "@hocuspocus/server";
import { loadDocument, NotFound, storeDocument } from "@incidex/core";
import { DOCUMENT_REFUSALS } from "@incidex/shared";
import * as Y from "yjs";

/**
 * How long to wait before retry number `attempt` (1, 2, ...): 1 s, doubling up to 30 s, and
 * each time a random amount between half and all of that, so documents that failed together
 * (the database went down) do not all retry in the same moment.
 */
export function retryDelay(attempt: number, random = Math.random): number {
  const ceiling = Math.min(30_000, 1_000 * 2 ** (attempt - 1));
  return Math.round(ceiling / 2 + (random() * ceiling) / 2);
}

export class Persistence implements Extension {
  extensionName = "Persistence";

  /** Documents whose last save failed: failures in a row, and the timer of the next try. */
  private readonly failing = new Map<
    string,
    { attempts: number; timer: ReturnType<typeof setTimeout> }
  >();

  async onLoadDocument({ documentName, document }: onLoadDocumentPayload) {
    // A failure refuses the document. Starting from an empty one instead, its next save would
    // overwrite the stored text. Hocuspocus sends the error's `reason` to the client, which
    // otherwise gets "permission-denied" and gives up: after a database blip it must retry.
    let state: Uint8Array | null;
    try {
      state = await loadDocument(documentName);
    } catch (error) {
      throw Object.assign(
        new Error(`Could not open ${documentName}`, { cause: error }),
        {
          reason:
            error instanceof NotFound
              ? DOCUMENT_REFUSALS.notFound
              : DOCUMENT_REFUSALS.unavailable,
        },
      );
    }
    // The binary state, with the ids every open tab already has: rebuilt from text, the
    // characters would get new ids, and a tab holding the old ones would show the text twice.
    if (state) Y.applyUpdate(document, state);
  }

  async onStoreDocument(payload: onStoreDocumentPayload) {
    const { documentName, document, instance } = payload;
    const failing = this.failing.get(documentName);
    // This save replaces a scheduled retry: it writes the newest state anyway.
    clearTimeout(failing?.timer);
    try {
      await storeDocument(documentName, Y.encodeStateAsUpdate(document));
    } catch (error) {
      if (error instanceof NotFound) {
        this.failing.delete(documentName);
        console.error(
          `Not saving ${documentName}: its incident no longer exists.`,
        );
        return;
      }
      const attempts = (failing?.attempts ?? 0) + 1;
      const delay = retryDelay(attempts);
      const timer = setTimeout(() => {
        // Unloaded meanwhile (only after a save worked): nothing left to retry.
        if (instance.documents.get(documentName) !== document) return;
        void instance.storeDocumentHooks(document, payload, true);
      }, delay);
      this.failing.set(documentName, { attempts, timer });
      console.error(
        `Could not save ${documentName} (attempt ${attempts}); trying again in ${delay} ms.`,
      );
      // Hocuspocus logs the error itself.
      throw error;
    }
    if (failing) {
      this.failing.delete(documentName);
      console.error(
        `Saved ${documentName} after ${failing.attempts} failed attempts.`,
      );
    }
  }

  async beforeUnloadDocument({ documentName }: beforeUnloadDocumentPayload) {
    // Refusing keeps the document in memory: it holds changes that only this process has.
    if (this.failing.has(documentName)) {
      throw new Error(`${documentName} is not saved yet; keeping it in memory`);
    }
  }
}
