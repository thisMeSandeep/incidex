"use client";

// A page's one connection to the realtime server (steps 4.2 to 4.4): one shared document (the
// notes on the incident page, the postmortem on its own page, 6.3) and its awareness, which
// carries cursors and who is here. It wraps the page, so its editors and the presence list
// share it.
//
// One Y.Doc and one provider for the page's life. A refusal, a retry or a role change reconnects
// the same provider (each attempt asks the web app for a fresh token), so what was typed
// meanwhile stays in the document, and the editor's carets stay bound to the same awareness.
import { HocuspocusProvider } from "@hocuspocus/provider";
import { DOCUMENT_REFUSALS, type DocumentKind } from "@incidex/shared";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import * as Y from "yjs";
import { issueDocumentTokenAction } from "@/actions/documents";

export interface LiveState {
  connection: "connecting" | "connected" | "disconnected";
  synced: boolean;
  unsent: number;
  /** What the server allows this connection; the page's guess until it answers. */
  readOnly: boolean;
  /** Why the document cannot be opened (or were closed), if so. */
  refused?: string;
  /** Changes typed before writing was closed (a demotion, a reopened incident) that the server will not take. */
  lost: boolean;
}

/** Not a server reason: the socket was closed for a message over the server's limit. */
export const TOO_LARGE = "too-large";

/** Refusals that may pass by themselves: ask again later. The others need the person. */
const RETRIED: string[] = [
  DOCUMENT_REFUSALS.unavailable,
  DOCUMENT_REFUSALS.invalidToken,
];

interface Live {
  /** Undefined until the page runs in the browser. */
  doc?: Y.Doc;
  provider?: HocuspocusProvider;
  state: LiveState;
  /** The page's guess at read-only, for the editor's first render. */
  initialReadOnly: boolean;
}

/** Before the server has answered. */
const startState = (readOnly: boolean): LiveState => ({
  connection: "connecting",
  synced: false,
  unsent: 0,
  readOnly,
  lost: false,
});

const LiveContext = createContext<Live | null>(null);

export function useLive(): Live {
  const live = useContext(LiveContext);
  if (!live) throw new Error("useLive outside <LiveConnection>");
  return live;
}

export function LiveConnection({
  url,
  name,
  slug,
  incidentId,
  kind,
  readOnly: initialReadOnly,
  children,
}: {
  /** The realtime server's address. */
  url: string;
  /** The document name (documentName in shared). */
  name: string;
  slug: string;
  incidentId: string;
  /** Which of the incident's documents `name` is. */
  kind: DocumentKind;
  /** From the page's own role check; the server's answer replaces it. */
  readOnly: boolean;
  children: ReactNode;
}) {
  const [connection, setConnection] = useState<{
    doc: Y.Doc;
    provider: HocuspocusProvider;
  }>();
  const [state, setState] = useState(() => startState(initialReadOnly));
  // Read once, when the effect starts; later the server decides.
  const initialReadOnlyRef = useRef(initialReadOnly);

  useEffect(() => {
    const update = (change: Partial<LiveState>) =>
      setState((current) => ({ ...current, ...change }));

    // Not only the first time: after a click to another page, Next.js keeps this one hidden with
    // its state and runs this again on return. The last connection's "saved" is not this one's.
    setState(startState(initialReadOnlyRef.current));
    const doc = new Y.Doc();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let refusals = 0;
    // Set by `token` when the web app (not the realtime server) gave no token, so the refusal
    // shows the real reason instead of the provider's "Failed to get token".
    let tokenProblem: string | undefined;
    // Unsent changes when a role change closed the document.
    let pendingAtRoleChange = false;
    let stopped = false;

    const token = async () => {
      tokenProblem = undefined;
      let result: Awaited<ReturnType<typeof issueDocumentTokenAction>>;
      try {
        result = await issueDocumentTokenAction(slug, incidentId, kind);
      } catch (error) {
        // The web app is unreachable or failed: worth asking again.
        tokenProblem = DOCUMENT_REFUSALS.unavailable;
        throw error;
      }
      if (!result.token) {
        tokenProblem = result.refused ?? DOCUMENT_REFUSALS.notFound;
        throw new Error(tokenProblem);
      }
      return result.token;
    };

    const provider = new HocuspocusProvider({
      url,
      name,
      document: doc,
      token,
      onStatus: ({ status }) => update({ connection: status }),
      onAuthenticated: ({ scope }) => {
        const readOnly = scope === "readonly";
        update({ readOnly, lost: readOnly && pendingAtRoleChange });
      },
      onSynced: ({ state: synced }) => {
        if (synced) refusals = 0;
        update(synced ? { synced, refused: undefined } : { synced });
      },
      onUnsyncedChanges: ({ number }) => update({ unsent: number }),
      onAuthenticationFailed: ({ reason }) => {
        const why = tokenProblem ?? reason;
        if (!RETRIED.includes(why)) {
          stop(why);
          return;
        }
        update({ refused: why, synced: false });
        // Ask again, waiting longer each time (2 s, 4 s, ... 30 s), at a random point so tabs
        // do not all ask together.
        refusals += 1;
        const ceiling = Math.min(30_000, 1_000 * 2 ** refusals);
        retryTimer = setTimeout(
          reconnect,
          ceiling / 2 + (Math.random() * ceiling) / 2,
        );
      },
      onClose: ({ event }) => {
        // The server closed this document (the socket may stay open): access changed.
        if (event.reason === DOCUMENT_REFUSALS.roleChanged) {
          pendingAtRoleChange = provider.hasUnsyncedChanges;
          // Not inside the provider's own callback: it is still handling the message.
          setTimeout(reconnect, 0);
        } else if (
          event.reason === DOCUMENT_REFUSALS.signedOut ||
          event.reason === DOCUMENT_REFUSALS.notFound
        ) {
          setTimeout(() => stop(event.reason), 0);
        } else if (event.code === 1009) {
          // A change too large to send. Reconnecting would send it again, and again.
          setTimeout(() => stop(TOO_LARGE), 0);
        }
      },
    });

    // A new socket, so the provider sends a fresh token on open. `disconnect()` only starts
    // closing it, and `connect()` does nothing while the socket still counts as connected (and
    // then nothing reconnects it), so connect once it has really closed.
    function reconnect() {
      if (stopped) return;
      if (provider.configuration.websocketProvider.status === "disconnected") {
        void provider.connect();
        return;
      }
      const onStatus = ({ status }: { status: string }) => {
        if (status !== "disconnected") return;
        provider.off("status", onStatus);
        if (!stopped) void provider.connect();
      };
      provider.on("status", onStatus);
      provider.disconnect();
    }

    function stop(reason: string) {
      stopped = true;
      clearTimeout(retryTimer);
      update({ refused: reason, synced: false });
      provider.disconnect();
    }

    // Leaving with changes the server has not confirmed: they would exist nowhere else.
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (provider.hasUnsyncedChanges) event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);

    setConnection({ doc, provider });
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      window.removeEventListener("beforeunload", onBeforeUnload);
      setConnection(undefined);
      provider.destroy();
      doc.destroy();
    };
  }, [url, name, slug, incidentId, kind]);

  return (
    <LiveContext.Provider
      value={{
        doc: connection?.doc,
        provider: connection?.provider,
        state,
        initialReadOnly: initialReadOnlyRef.current,
      }}
    >
      {children}
    </LiveContext.Provider>
  );
}
