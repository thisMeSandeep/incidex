"use client";

import { HocuspocusProvider } from "@hocuspocus/provider";
import { DOCUMENT_REFUSALS } from "@incidex/shared";
import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";

interface State {
  connection: "connecting" | "connected" | "disconnected";
  synced: boolean;
  unsent: number;
  /** Why the server refused the document, if it did. */
  refused?: string;
}

/**
 * A textarea bound to the Y.Text "notes" of one shared document. Typing changes the local
 * document first (so it never waits for the network), and the provider sends the change.
 */
export function NotesTextarea({
  url,
  name,
  readOnly,
}: {
  url: string;
  name: string;
  readOnly: boolean;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [state, setState] = useState<State>({
    connection: "connecting",
    synced: false,
    unsent: 0,
  });

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const update = (change: Partial<State>) =>
      setState((current) => ({ ...current, ...change }));

    // One document for the page's life: a new provider after a refusal reuses it, so what
    // was typed meanwhile is kept and merged.
    const doc = new Y.Doc();
    const text = doc.getText("notes");
    let provider: HocuspocusProvider | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let refusals = 0;

    const connect = () => {
      provider = new HocuspocusProvider({
        url,
        name,
        document: doc,
        onStatus: ({ status }) => update({ connection: status }),
        onSynced: ({ state: synced }) => {
          if (synced) refusals = 0;
          update(synced ? { synced, refused: undefined } : { synced });
        },
        onUnsyncedChanges: ({ number }) => update({ unsent: number }),
        onAuthenticationFailed: ({ reason }) => {
          update({ refused: reason, synced: false });
          if (reason !== DOCUMENT_REFUSALS.unavailable) return;
          // The server could not load it (its database is down): ask again, waiting longer
          // each time (2 s, 4 s, ... 30 s), at a random point so tabs do not ask together.
          refusals += 1;
          const ceiling = Math.min(30_000, 1_000 * 2 ** refusals);
          retryTimer = setTimeout(
            () => {
              provider?.destroy();
              connect();
            },
            ceiling / 2 + (Math.random() * ceiling) / 2,
          );
        },
      });
    };

    // Remote changes into the textarea. The selection is kept as relative positions: they
    // name characters (ids), not offsets, so they still point at the same place after
    // someone else's edit before it. Taken before the change is applied, used after.
    let selection: [Y.RelativePosition, Y.RelativePosition] | undefined;
    const beforeRemote = (transaction: Y.Transaction) => {
      if (transaction.local) return;
      selection = [
        Y.createRelativePositionFromTypeIndex(text, textarea.selectionStart),
        Y.createRelativePositionFromTypeIndex(text, textarea.selectionEnd),
      ];
    };
    const onRemote = (_: Y.YTextEvent, transaction: Y.Transaction) => {
      if (transaction.local) return;
      const focused = document.activeElement === textarea;
      textarea.value = text.toString();
      if (focused && selection) {
        const [start, end] = selection.map(
          (position) =>
            Y.createAbsolutePositionFromRelativePosition(position, doc)
              ?.index ?? 0,
        );
        textarea.setSelectionRange(start ?? 0, end ?? 0);
      }
    };
    doc.on("beforeTransaction", beforeRemote);
    text.observe(onRemote);

    // Local typing into the document: only the part that changed, so a concurrent edit
    // elsewhere is not overwritten.
    const onInput = () => {
      const [index, removed, inserted] = diff(text.toString(), textarea.value);
      doc.transact(() => {
        if (removed > 0) text.delete(index, removed);
        if (inserted) text.insert(index, inserted);
      });
    };
    if (!readOnly) textarea.addEventListener("input", onInput);

    // Leaving with changes the server has not confirmed: they would exist nowhere else.
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (provider?.hasUnsyncedChanges) event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);

    connect();
    return () => {
      clearTimeout(retryTimer);
      window.removeEventListener("beforeunload", onBeforeUnload);
      textarea.removeEventListener("input", onInput);
      provider?.destroy();
      doc.destroy();
    };
  }, [url, name, readOnly]);

  return (
    <div className="flex flex-col gap-2">
      <textarea
        ref={textareaRef}
        readOnly={readOnly}
        rows={16}
        placeholder={
          readOnly ? "No notes yet." : "Notes for everyone on this incident…"
        }
        className="w-full rounded border border-zinc-300 p-2 font-mono text-sm"
      />
      <p className="text-sm text-zinc-500" aria-live="polite">
        {message(state, readOnly)}
      </p>
    </div>
  );
}

function message(state: State, readOnly: boolean): string {
  if (state.refused === DOCUMENT_REFUSALS.unavailable) {
    return "The notes server cannot load these notes right now. Trying again… You can keep typing.";
  }
  if (state.refused) {
    return "These notes cannot be opened. The incident may have been deleted.";
  }
  if (state.connection === "disconnected") {
    return "Offline. Reconnecting… You can keep typing; changes are sent when the connection is back.";
  }
  if (!state.synced) return "Connecting…";
  if (readOnly) return "Read only: viewers cannot change the notes.";
  return state.unsent > 0 ? "Sending changes…" : "All changes sent.";
}

/**
 * What changed between two versions of the text: [index, characters removed, text inserted].
 * The common start and end are kept; never split a character made of two UTF-16 units (an
 * emoji), which Yjs counts like JavaScript strings.
 */
export function diff(before: string, after: string): [number, number, string] {
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before[start] === after[start]) start += 1;
  if (start > 0 && isHighSurrogate(before.charCodeAt(start - 1))) start -= 1;

  let end = 0;
  while (
    end < max - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end += 1;
  }
  if (end > 0 && isLowSurrogate(before.charCodeAt(before.length - end))) {
    end -= 1;
  }
  return [
    start,
    before.length - start - end,
    after.slice(start, after.length - end),
  ];
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;
