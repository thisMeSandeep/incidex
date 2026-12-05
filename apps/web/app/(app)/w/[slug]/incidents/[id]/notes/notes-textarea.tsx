"use client";

import { HocuspocusProvider } from "@hocuspocus/provider";
import { DOCUMENT_REFUSALS } from "@incidex/shared";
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
}

/** Refusals that may pass by themselves: ask again later. The others need the person. */
const RETRIED: string[] = [
  DOCUMENT_REFUSALS.unavailable,
  DOCUMENT_REFUSALS.invalidToken,
];

/**
 * A textarea bound to the Y.Text "notes" of one shared document. Typing changes the local
 * document first (so it never waits for the network), and the provider sends the change.
 *
 * Before every connection attempt it asks the web app for a one-minute token (step 4.2). The
 * realtime server checks it, decides read-only from the database, and checks again every
 * minute while connected: a role change closes the document and this page reconnects.
 */
export function NotesTextarea({
  url,
  name,
  slug,
  incidentId,
  readOnly: initialReadOnly,
}: {
  url: string;
  name: string;
  slug: string;
  incidentId: string;
  /** From the page's own role check; the server's answer replaces it. */
  readOnly: boolean;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [state, setState] = useState<State>({
    connection: "connecting",
    synced: false,
    unsent: 0,
    readOnly: initialReadOnly,
    lost: false,
  });
  // Read once, when the effect starts; later the server decides.
  const initialReadOnlyRef = useRef(initialReadOnly);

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
    let readOnly = initialReadOnlyRef.current;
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

    const stop = (reason: string) => {
      stopped = true;
      update({ refused: reason, synced: false });
      provider?.destroy();
    };

    const reconnect = () => {
      if (stopped) return;
      provider?.destroy();
      connect();
    };

    const connect = () => {
      provider = new HocuspocusProvider({
        url,
        name,
        document: doc,
        token,
        onStatus: ({ status }) => update({ connection: status }),
        onAuthenticated: ({ scope }) => {
          readOnly = scope === "readonly";
          update({
            readOnly,
            lost: readOnly && pendingAtRoleChange,
          });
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
          // Ask again, waiting longer each time (2 s, 4 s, ... 30 s), at a random point so
          // tabs do not all ask together. Each attempt gets a fresh token.
          refusals += 1;
          const ceiling = Math.min(30_000, 1_000 * 2 ** refusals);
          retryTimer = setTimeout(
            reconnect,
            ceiling / 2 + (Math.random() * ceiling) / 2,
          );
        },
        // The server closed this document (the socket may stay open): access changed.
        onClose: ({ event }) => {
          if (event.reason === DOCUMENT_REFUSALS.roleChanged) {
            pendingAtRoleChange = provider?.hasUnsyncedChanges ?? false;
            // Not inside the provider's own callback: it is still handling the message.
            setTimeout(reconnect, 0);
          } else if (
            event.reason === DOCUMENT_REFUSALS.signedOut ||
            event.reason === DOCUMENT_REFUSALS.notFound
          ) {
            setTimeout(() => stop(event.reason), 0);
          }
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
    // elsewhere is not overwritten. The textarea is read-only for viewers; the server drops
    // their edits anyway.
    const onInput = () => {
      if (readOnly) return;
      const [index, removed, inserted] = diff(text.toString(), textarea.value);
      doc.transact(() => {
        if (removed > 0) text.delete(index, removed);
        if (inserted) text.insert(index, inserted);
      });
    };
    textarea.addEventListener("input", onInput);

    // Leaving with changes the server has not confirmed: they would exist nowhere else.
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (provider?.hasUnsyncedChanges) event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);

    connect();
    return () => {
      stopped = true;
      clearTimeout(retryTimer);
      window.removeEventListener("beforeunload", onBeforeUnload);
      textarea.removeEventListener("input", onInput);
      provider?.destroy();
      doc.destroy();
    };
  }, [url, name, slug, incidentId]);

  const signInHref =
    typeof window === "undefined"
      ? "/sign-in"
      : `/sign-in?next=${encodeURIComponent(window.location.pathname)}`;

  return (
    <div className="flex flex-col gap-2">
      <textarea
        ref={textareaRef}
        readOnly={state.readOnly}
        rows={16}
        placeholder={
          state.readOnly
            ? "No notes yet."
            : "Notes for everyone on this incident…"
        }
        className="w-full rounded border border-zinc-300 p-2 font-mono text-sm"
      />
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

function message(state: State): string {
  switch (state.refused) {
    case undefined:
      break;
    case DOCUMENT_REFUSALS.unavailable:
    case DOCUMENT_REFUSALS.invalidToken:
      return "The notes cannot be loaded right now. Trying again… You can keep typing.";
    case DOCUMENT_REFUSALS.signedOut:
      return "You are signed out, so these notes no longer update. Copy anything you typed that is not saved, then sign in.";
    default:
      return "These notes cannot be opened. The incident may have been deleted, or you may no longer be a member of this workspace.";
  }
  if (state.lost) {
    return "Your role changed to viewer, so your last changes were not saved. Copy them now; reloading the page shows the saved notes.";
  }
  if (state.connection === "disconnected") {
    return "Offline. Reconnecting… You can keep typing; changes are sent when the connection is back.";
  }
  if (!state.synced) return "Connecting…";
  if (state.readOnly) return "Read only: viewers cannot change the notes.";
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
