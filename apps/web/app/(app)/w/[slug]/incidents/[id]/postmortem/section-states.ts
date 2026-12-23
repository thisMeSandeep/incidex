"use client";

// Which postmortem sections are empty, and which an AI draft is being written into (step 6.4),
// read from the shared document, so every page agrees.
import {
  POSTMORTEM_DRAFT_STALE_MS,
  POSTMORTEM_DRAFTS,
  POSTMORTEM_SECTIONS,
  type PostmortemField,
} from "@incidex/shared";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import * as Y from "yjs";

export interface SectionStates {
  empty: PostmortemField[];
  drafting: PostmortemField[];
}

const hasText = (node: unknown): boolean =>
  node instanceof Y.XmlText
    ? node.length > 0
    : node instanceof Y.XmlFragment && node.toArray().some(hasText);

export function sectionStates(doc: Y.Doc, now = Date.now()): SectionStates {
  const drafts = doc.getMap(POSTMORTEM_DRAFTS);
  const fields = POSTMORTEM_SECTIONS.map(({ field }) => field);
  return {
    empty: fields.filter((field) => !hasText(doc.getXmlFragment(field))),
    drafting: fields.filter((field) => {
      const draft = drafts.get(field) as { startedAt?: unknown } | undefined;
      // An old one was interrupted: nobody should wait for it, or be locked out by it.
      return now - Number(draft?.startedAt ?? 0) < POSTMORTEM_DRAFT_STALE_MS;
    }),
  };
}

export function useSectionStates(doc: Y.Doc | undefined): SectionStates {
  const subscribe = useCallback(
    (changed: () => void) => {
      doc?.on("update", changed);
      // Drafts also become old without any change.
      const timer = setInterval(changed, 5_000);
      return () => {
        doc?.off("update", changed);
        clearInterval(timer);
      };
    },
    [doc],
  );
  // A string: React compares snapshots by identity, and most updates change nothing here.
  const snapshot = useSyncExternalStore(
    subscribe,
    () => (doc ? JSON.stringify(sectionStates(doc)) : NOTHING),
    () => NOTHING,
  );
  return useMemo(() => JSON.parse(snapshot) as SectionStates, [snapshot]);
}

const NOTHING = JSON.stringify({ empty: [], drafting: [] });
