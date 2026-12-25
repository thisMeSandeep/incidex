"use client";

// The incident's shared notes (step 4.3): one shared editor on the notes document.
import { DOCUMENT_FIELD, DOCUMENT_MAX_SIZE } from "@incidex/shared";
import type { Editor } from "@tiptap/react";
import { useState } from "react";
import { EditorToolbar } from "./editor-toolbar";
import { useLive } from "./live-connection";
import { DocumentStatus, type EditorUser, SharedEditor } from "./shared-editor";

/** About how much of the window the bars above the text cover. */
const COVERED = 190;
const MAX = DOCUMENT_MAX_SIZE.toLocaleString("en");

export function NotesEditor({ user }: { user: EditorUser }) {
  const { doc, provider, state, initialReadOnly } = useLive();
  /** The editor refused a change that would pass DOCUMENT_MAX_SIZE. */
  const [full, setFull] = useState(false);
  /** The document's size, in ProseMirror positions. */
  const [size, setSize] = useState(0);
  const [editor, setEditor] = useState<Editor | null>(null);
  const editable = !state.readOnly && state.refused === undefined;

  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-md border border-input transition-colors duration-150 ease-quiet focus-within:border-muted-foreground">
        {/* Its place is kept while the notes load, so nothing jumps. */}
        {editable && (
          // Stays under the incident's bar while long notes scroll.
          <div className="sticky top-[calc(3.5rem+var(--bar-height,7rem))] z-5 rounded-t-md bg-card md:top-(--bar-height,7rem)">
            <EditorToolbar editor={editor} />
          </div>
        )}
        {doc && provider ? (
          <SharedEditor
            doc={doc}
            provider={provider}
            field={DOCUMENT_FIELD}
            label="Shared notes"
            placeholder={
              initialReadOnly
                ? "No notes yet."
                : "What you know so far: ideas, links, commands to run…"
            }
            className="notes-framed"
            user={user}
            editable={editable}
            covered={COVERED}
            initialEditable={!initialReadOnly}
            onEditor={setEditor}
            onFull={() => setFull(true)}
            onSize={(next) => {
              setSize(next);
              setFull(false);
            }}
          />
        ) : (
          <div className="min-h-40 p-3 text-sm text-muted-foreground">
            Loading notes…
          </div>
        )}
      </div>
      <DocumentStatus
        state={state}
        full={
          full
            ? `The notes are full (${MAX} characters). That change was not made: shorten something first, or put long logs in a finding.`
            : undefined
        }
        readOnly="viewers cannot change the notes."
        lost="Your role changed to viewer."
        note={
          size > DOCUMENT_MAX_SIZE * 0.9
            ? ` Nearly full: ${size.toLocaleString("en")} of ${MAX} characters.`
            : ""
        }
      />
    </div>
  );
}
