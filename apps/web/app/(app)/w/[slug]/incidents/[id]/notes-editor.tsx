"use client";

// The incident's shared notes (step 4.3): one shared editor on the notes document.
import { DOCUMENT_FIELD, DOCUMENT_MAX_SIZE } from "@incidex/shared";
import { useState } from "react";
import { useLive } from "./live-connection";
import { DocumentStatus, type EditorUser, SharedEditor } from "./shared-editor";

const MAX = DOCUMENT_MAX_SIZE.toLocaleString("en");

export function NotesEditor({ user }: { user: EditorUser }) {
  const { doc, provider, state, initialReadOnly } = useLive();
  /** The editor refused a change that would pass DOCUMENT_MAX_SIZE. */
  const [full, setFull] = useState(false);
  /** The document's size, in ProseMirror positions. */
  const [size, setSize] = useState(0);

  return (
    <div className="flex flex-col gap-2">
      {doc && provider ? (
        <SharedEditor
          doc={doc}
          provider={provider}
          field={DOCUMENT_FIELD}
          label="Shared notes"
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
        <div className="min-h-40 rounded border border-input p-3 text-sm text-muted-foreground">
          Loading notes…
        </div>
      )}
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
