"use client";

// The incident's shared notes (step 4.3): Tiptap bound to the Yjs document that LiveConnection
// keeps open. Each person's caret shows their name, which the server takes from their session
// (4.3), and the server decides who may write (4.2); this page only follows what it is told.
import type { HocuspocusProvider } from "@hocuspocus/provider";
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
import type * as Y from "yjs";
import { type LiveState, TOO_LARGE, useLive } from "./live-connection";

interface User {
  id: string;
  name: string;
}

export function NotesEditor({ user }: { user: User }) {
  const { doc, provider, state, initialReadOnly } = useLive();
  /** The editor refused a change that would pass DOCUMENT_MAX_SIZE. */
  const [full, setFull] = useState(false);
  /** The document's size, in ProseMirror positions. */
  const [size, setSize] = useState(0);

  const signInHref =
    typeof window === "undefined"
      ? "/sign-in"
      : `/sign-in?next=${encodeURIComponent(window.location.pathname)}`;

  return (
    <div className="flex flex-col gap-2">
      {doc && provider ? (
        <Editor
          doc={doc}
          provider={provider}
          user={user}
          editable={!state.readOnly && state.refused === undefined}
          initialEditable={!initialReadOnly}
          onFull={() => setFull(true)}
          onSize={(next) => {
            setSize(next);
            setFull(false);
          }}
        />
      ) : (
        <div className="min-h-40 rounded border border-zinc-300 p-3 text-sm text-zinc-500">
          Loading notes…
        </div>
      )}
      <p className="text-sm text-zinc-500" aria-live="polite">
        {message(state, full, size)}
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
  user: User;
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
          // Shown to others until the server replaces it with the same, checked values. The id
          // also lets this tab find itself in the presence list (4.4).
          user: { id: user.id, name: user.name, color: userColor(user.id) },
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

function message(state: LiveState, full: boolean, size: number): string {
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
  if (full) {
    return `The notes are full (${DOCUMENT_MAX_SIZE.toLocaleString("en")} characters). That change was not made: shorten something first, or put long logs in a finding.`;
  }
  if (state.connection === "disconnected") {
    return "Offline. Reconnecting… You can keep typing; changes are sent when the connection is back.";
  }
  if (!state.synced) return "Connecting…";
  if (state.readOnly) return "Read only: viewers cannot change the notes.";
  const nearlyFull =
    size > DOCUMENT_MAX_SIZE * 0.9
      ? ` Nearly full: ${size.toLocaleString("en")} of ${DOCUMENT_MAX_SIZE.toLocaleString("en")} characters.`
      : "";
  return (
    (state.unsent > 0 ? "Sending changes…" : "All changes sent.") + nearlyFull
  );
}
