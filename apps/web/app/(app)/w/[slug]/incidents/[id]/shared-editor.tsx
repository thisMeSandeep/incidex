"use client";

// An editor on one field of the shared document that LiveConnection keeps open (steps 4.3, 6.3):
// Tiptap bound to a Y.XmlFragment. The notes are one of these, the postmortem is one per section.
// Each person's caret shows their name, which the server takes from their session (4.3), and the
// server decides who may write (4.2); this only follows what it is told.
import type { HocuspocusProvider } from "@hocuspocus/provider";
import {
  DOCUMENT_MAX_SIZE,
  DOCUMENT_REFUSALS,
  userColor,
} from "@incidex/shared";
import { type AnyExtension, type Editor, Extension } from "@tiptap/core";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { ySyncPluginKey } from "@tiptap/y-tiptap";
import { LockIcon, TriangleAlertIcon, WifiOffIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import type * as Y from "yjs";
import { type LiveState, TOO_LARGE } from "./live-connection";

export interface EditorUser {
  id: string;
  name: string;
}

/**
 * Refuses local changes that would grow the document past `max`. Tiptap's own
 * CharacterCount limit is not used: it would also refuse changes arriving from others, and an
 * editor that skipped a remote change no longer matches the Yjs document, so its next edit
 * would delete that change for everyone.
 */
const SizeLimit = Extension.create<{
  max: number;
  onFull: () => void;
}>({
  name: "sizeLimit",
  addOptions() {
    return { max: DOCUMENT_MAX_SIZE, onFull: () => {} };
  },
  addProseMirrorPlugins() {
    const { max, onFull } = this.options;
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
          if (size <= max || size <= state.doc.content.size) {
            return true;
          }
          onFull();
          return false;
        },
      }),
    ];
  },
});

export function SharedEditor({
  doc,
  provider,
  field,
  label,
  placeholder,
  user,
  editable,
  initialEditable,
  maxSize = DOCUMENT_MAX_SIZE,
  extensions = [],
  className = "",
  covered = 0,
  onFull,
  onSize,
  onEditor,
}: {
  doc: Y.Doc;
  provider: HocuspocusProvider;
  /** The Y.XmlFragment in the document. */
  field: string;
  /** What a screen reader calls it. */
  label: string;
  /** Shown while there is no text. */
  placeholder?: string;
  user: EditorUser;
  editable: boolean;
  initialEditable: boolean;
  maxSize?: number;
  /** Read once, when the editor is made. */
  extensions?: AnyExtension[];
  className?: string;
  /** Pixels at the top of the window under bars that stick: the caret is kept out of them. */
  covered?: number;
  /** A change was refused: it would pass `maxSize`. */
  onFull: () => void;
  /** The text changed; its size in ProseMirror positions. */
  onSize: (size: number) => void;
  /** The editor itself, for buttons outside it; null when it goes away. */
  onEditor?: (editor: Editor | null) => void;
}) {
  // The latest callbacks, without rebuilding the editor when they change.
  const callbacks = useRef({ onFull, onSize, onEditor });
  callbacks.current = { onFull, onSize, onEditor };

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
        Collaboration.configure({ document: doc, field }),
        CollaborationCaret.configure({
          provider,
          // Shown to others until the server replaces it with the same, checked values. The id
          // also lets this tab find itself in the presence list (4.4).
          user: { id: user.id, name: user.name, color: userColor(user.id) },
        }),
        SizeLimit.configure({
          max: maxSize,
          onFull: () => callbacks.current.onFull(),
        }),
        ...extensions,
      ],
      editorProps: {
        scrollThreshold: { top: covered, right: 0, bottom: 0, left: 0 },
        scrollMargin: { top: covered + 5, right: 5, bottom: 5, left: 5 },
        attributes: {
          class: `notes-editor ${className}`,
          "aria-label": label,
          ...(placeholder && {
            "aria-placeholder": placeholder,
            "data-placeholder": placeholder,
          }),
        },
      },
      onUpdate: ({ editor }) =>
        callbacks.current.onSize(editor.state.doc.content.size),
    },
    [doc, provider, field],
  );

  useEffect(() => {
    if (editor && editor.isEditable !== editable) editor.setEditable(editable);
  }, [editor, editable]);

  useEffect(() => {
    callbacks.current.onEditor?.(editor);
    return () => callbacks.current.onEditor?.(null);
  }, [editor]);

  return <EditorContent editor={editor} />;
}

/** One line on whether the document is open, saved and writable, and what to do if not. */
export function DocumentStatus({
  state,
  full,
  readOnly,
  lost,
  note = "",
}: {
  state: LiveState;
  /** What to say about a change refused for its size, if one just was. */
  full?: string;
  /** Why this person cannot write, when the server says so. */
  readOnly: string;
  /** Why the last changes were not taken, when access changed while typing. */
  lost: string;
  /** Added when all is well. */
  note?: string;
}) {
  const signInHref =
    typeof window === "undefined"
      ? "/sign-in"
      : `/sign-in?next=${encodeURIComponent(window.location.pathname)}`;
  // Text may be lost, or cannot be written: amber, with a shape for who does not see the colour.
  const attention = state.refused !== undefined || state.lost || Boolean(full);
  const Icon = attention
    ? TriangleAlertIcon
    : state.connection === "disconnected"
      ? WifiOffIcon
      : state.synced && state.readOnly
        ? LockIcon
        : null;
  return (
    <p
      className={`text-sm ${attention ? "rounded-lg bg-warning-tint px-3 py-2 text-warning-foreground" : "text-muted-foreground"}`}
      aria-live="polite"
    >
      {Icon && (
        <Icon
          aria-hidden="true"
          className="mr-1.5 inline size-4 align-[-0.2em]"
        />
      )}
      {message(state, { full, readOnly, lost, note })}
      {state.refused === DOCUMENT_REFUSALS.signedOut && (
        <>
          {" "}
          <Link href={signInHref} className="underline">
            Sign in again
          </Link>
        </>
      )}
    </p>
  );
}

function message(
  state: LiveState,
  text: { full?: string; readOnly: string; lost: string; note: string },
): string {
  switch (state.refused) {
    case undefined:
      break;
    case DOCUMENT_REFUSALS.unavailable:
    case DOCUMENT_REFUSALS.invalidToken:
      return "This text cannot be loaded right now. Trying again… You can keep typing.";
    case DOCUMENT_REFUSALS.signedOut:
      return "You are signed out, so this text no longer updates. Copy anything you typed that is not saved, then sign in.";
    case TOO_LARGE:
      return "Your last change is too large to send, so it was not saved. Copy what you need, then reload the page.";
    default:
      return "This text cannot be opened. The incident may have been deleted, or you may no longer be a member of this workspace.";
  }
  if (state.lost) {
    return `${text.lost} Your last changes were not saved. Copy them now; reloading the page shows the saved text.`;
  }
  if (text.full) return text.full;
  if (state.connection === "disconnected") {
    return "Offline. Reconnecting… You can keep typing; changes are sent when the connection is back.";
  }
  if (!state.synced) return "Connecting…";
  if (state.readOnly) return `Read only: ${text.readOnly}`;
  return `${state.unsent > 0 ? "Sending changes…" : "All changes sent."}${text.note}`;
}
