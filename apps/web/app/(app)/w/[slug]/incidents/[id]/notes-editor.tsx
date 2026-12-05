"use client";

// The incident's shared notes (step 4.3): Tiptap bound to a Yjs document on the realtime server.
// Each person's caret shows their name, which the server takes from their session (4.3), and
// the server decides who may write (4.2); this page only follows what it is told.
import { HocuspocusProvider } from "@hocuspocus/provider";
import {
  DOCUMENT_FIELD,
  DOCUMENT_MAX_SIZE,
  DOCUMENT_REFUSALS,
  userColor,
} from "@incidex/shared";
import { Extension } from "@tiptap/core";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { ySyncPluginKey } from "@tiptap/y-tiptap";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { issueDocumentTokenAction } from "@/actions/documents";

interface State {
  connection: "connecting" | "connected" | "disconnected";
  synced: boolean;
  unsent: number;
  /** What the server allows this connection; the page's guess until it answers. */
  readOnly: boolean;
  /** Why the notes cannot be opened (or were closed), if so. */
  refused?: string;
  /** Changes typed before a demotion that the server will not take. */
  lost: boolean;
  /** The editor refused a change that would pass DOCUMENT_MAX_SIZE. */
  full: boolean;
  /** The document's size, in ProseMirror positions. */
  size: number;
}

/** Refusals that may pass by themselves: ask again later. The others need the person. */
const RETRIED: string[] = [
  DOCUMENT_REFUSALS.unavailable,
  DOCUMENT_REFUSALS.invalidToken,
];

/** Not a server reason: the socket was closed for a message over the server's limit. */
const TOO_LARGE = "too-large";

interface Props {
  /** The realtime server's address. */
  url: string;
  /** The document name (documentName in shared). */
  name: string;
  slug: string;
  incidentId: string;
  /** From the page's own role check; the server's answer replaces it. */
  readOnly: boolean;
  /** Who is typing, for this tab's own caret until the server's version arrives. */
  user: { id: string; name: string };
}

/**
 * Owns the connection: one Y.Doc and one provider for the page's life. A refusal, a retry or a
 * role change reconnects the same provider (each attempt asks the web app for a fresh token),
 * so what was typed meanwhile stays in the document and is merged when it is accepted.
 */
export function NotesEditor(props: Props) {
  const { url, name, slug, incidentId } = props;
  const [connection, setConnection] = useState<{
    doc: Y.Doc;
    provider: HocuspocusProvider;
  }>();
  const [state, setState] = useState<State>({
    connection: "connecting",
    synced: false,
    unsent: 0,
    readOnly: props.readOnly,
    lost: false,
    full: false,
    size: 0,
  });
  // Read once, when the effect starts; later the server decides.
  const initialReadOnly = useRef(props.readOnly);

  useEffect(() => {
    const update = (change: Partial<State>) =>
      setState((current) => ({ ...current, ...change }));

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
        result = await issueDocumentTokenAction(slug, incidentId);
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
  }, [url, name, slug, incidentId]);

  const signInHref =
    typeof window === "undefined"
      ? "/sign-in"
      : `/sign-in?next=${encodeURIComponent(window.location.pathname)}`;

  return (
    <div className="flex flex-col gap-2">
      {connection ? (
        <Editor
          key={name}
          doc={connection.doc}
          provider={connection.provider}
          user={props.user}
          editable={!state.readOnly && state.refused === undefined}
          initialEditable={!initialReadOnly.current}
          onFull={() => setState((s) => ({ ...s, full: true }))}
          onSize={(size) =>
            setState((s) =>
              s.size === size && !s.full ? s : { ...s, size, full: false },
            )
          }
        />
      ) : (
        <div className="min-h-40 rounded border border-zinc-300 p-3 text-sm text-zinc-500">
          Loading notes…
        </div>
      )}
      <p className="text-sm text-zinc-500" aria-live="polite">
        {message(state)}
        {state.refused === DOCUMENT_REFUSALS.signedOut && (
          <>
            {" "}
            <Link href={signInHref} className="underline">
              Sign in again
            </Link>
          </>
        )}
      </p>
    </div>
  );
}

/**
 * Refuses local changes that would grow the document past DOCUMENT_MAX_SIZE. Tiptap's own
 * CharacterCount limit is not used: it would also refuse changes arriving from others, and an
 * editor that skipped a remote change no longer matches the Yjs document, so its next edit
 * would delete that change for everyone.
 */
const SizeLimit = Extension.create<{ onFull: () => void }>({
  name: "sizeLimit",
  addOptions() {
    return { onFull: () => {} };
  },
  addProseMirrorPlugins() {
    const { onFull } = this.options;
    return [
      new Plugin({
        key: new PluginKey("sizeLimit"),
        filterTransaction: (transaction, state) => {
          // Others' changes and undo come through y-sync: always applied.
          if (!transaction.docChanged || transaction.getMeta(ySyncPluginKey)) {
            return true;
          }
          const size = transaction.doc.content.size;
          // Deleting is always allowed, also when already over (e.g. after a merge).
          if (size <= DOCUMENT_MAX_SIZE || size <= state.doc.content.size) {
            return true;
          }
          onFull();
          return false;
        },
      }),
    ];
  },
});

function Editor({
  doc,
  provider,
  user,
  editable,
  initialEditable,
  onFull,
  onSize,
}: {
  doc: Y.Doc;
  provider: HocuspocusProvider;
  user: Props["user"];
  editable: boolean;
  initialEditable: boolean;
  onFull: () => void;
  onSize: (size: number) => void;
}) {
  // The latest callbacks, without rebuilding the editor when they change.
  const callbacks = useRef({ onFull, onSize });
  callbacks.current = { onFull, onSize };

  const editor = useEditor(
    {
      // Rendered in the browser only: the document lives there, not on the server.
      immediatelyRender: false,
      editable: initialEditable,
      extensions: [
        StarterKit.configure({
          // Collaboration brings its own undo, which only undoes this person's changes.
          undoRedo: false,
          // Two editors adding the closing empty paragraph at once would add two.
          trailingNode: false,
        }),
        Collaboration.configure({ document: doc, field: DOCUMENT_FIELD }),
        CollaborationCaret.configure({
          provider,
          // Shown to others until the server replaces it with the same, checked values.
          user: { name: user.name, color: userColor(user.id) },
        }),
        SizeLimit.configure({ onFull: () => callbacks.current.onFull() }),
      ],
      editorProps: {
        attributes: {
          class: "notes-editor",
          "aria-label": "Shared notes",
        },
      },
      onUpdate: ({ editor }) =>
        callbacks.current.onSize(editor.state.doc.content.size),
    },
    [doc, provider],
  );

  useEffect(() => {
    if (editor && editor.isEditable !== editable) editor.setEditable(editable);
  }, [editor, editable]);

  return <EditorContent editor={editor} />;
}

function message(state: State): string {
  switch (state.refused) {
    case undefined:
      break;
    case DOCUMENT_REFUSALS.unavailable:
    case DOCUMENT_REFUSALS.invalidToken:
      return "The notes cannot be loaded right now. Trying again… You can keep typing.";
    case DOCUMENT_REFUSALS.signedOut:
      return "You are signed out, so these notes no longer update. Copy anything you typed that is not saved, then sign in.";
    case TOO_LARGE:
      return "Your last change is too large to send, so it was not saved. Copy what you need, then reload the page.";
    default:
      return "These notes cannot be opened. The incident may have been deleted, or you may no longer be a member of this workspace.";
  }
  if (state.lost) {
    return "Your role changed to viewer, so your last changes were not saved. Copy them now; reloading the page shows the saved notes.";
  }
  if (state.full) {
    return `The notes are full (${DOCUMENT_MAX_SIZE.toLocaleString("en")} characters). That change was not made: shorten something first, or put long logs in a finding.`;
  }
  if (state.connection === "disconnected") {
    return "Offline. Reconnecting… You can keep typing; changes are sent when the connection is back.";
  }
  if (!state.synced) return "Connecting…";
  if (state.readOnly) return "Read only: viewers cannot change the notes.";
  const nearlyFull =
    state.size > DOCUMENT_MAX_SIZE * 0.9
      ? ` Nearly full: ${state.size.toLocaleString("en")} of ${DOCUMENT_MAX_SIZE.toLocaleString("en")} characters.`
      : "";
  return (
    (state.unsent > 0 ? "Sending changes…" : "All changes sent.") + nearlyFull
  );
}
