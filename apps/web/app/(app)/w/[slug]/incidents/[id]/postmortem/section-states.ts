"use client";

// Which postmortem sections are empty, which an AI draft is being written into (step 6.4), and
// where the last one failed (6.5), read from the shared document, so every page agrees.
import {
  AI_GENERATED_MARK,
  type DraftFailure,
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
  /** Of those, the ones whose text stays until the new text is complete. */
  replacing: PostmortemField[];
  /** Holding AI text that nobody has checked. */
  unchecked: PostmortemField[];
  /** Until the next attempt; for a section that was empty, also until someone writes in it. */
  failed: Partial<Record<PostmortemField, DraftFailure>>;
}

const hasText = (node: unknown): boolean =>
  node instanceof Y.XmlText
    ? node.length > 0
    : node instanceof Y.XmlFragment && node.toArray().some(hasText);

const hasAiText = (node: unknown): boolean =>
  node instanceof Y.XmlText
    ? node
        .toDelta()
        .some(
          (part: { attributes?: Record<string, unknown> }) =>
            part.attributes?.[AI_GENERATED_MARK],
        )
    : node instanceof Y.XmlFragment && node.toArray().some(hasAiText);

export function sectionStates(doc: Y.Doc, now = Date.now()): SectionStates {
  const drafts = doc.getMap(POSTMORTEM_DRAFTS);
  const fields = POSTMORTEM_SECTIONS.map(({ field }) => field);
  const empty = fields.filter((field) => !hasText(doc.getXmlFragment(field)));
  const failed: SectionStates["failed"] = {};
  for (const field of fields) {
    // Anyone who may write the document can put anything here.
    const draft = drafts.get(field) as
      | { failed?: unknown; replaces?: unknown }
      | undefined;
    if (!draft?.failed || (!draft.replaces && !empty.includes(field))) continue;
    failed[field] =
      draft.failed === "misconfigured" ? "misconfigured" : "unavailable";
  }
  const drafting = fields.filter((field) => {
    const draft = drafts.get(field) as { startedAt?: unknown } | undefined;
    // An old one was interrupted: nobody should wait for it, or be locked out by it.
    return now - Number(draft?.startedAt ?? 0) < POSTMORTEM_DRAFT_STALE_MS;
  });
  const replacing = drafting.filter(
    (field) => (drafts.get(field) as { replaces?: unknown }).replaces === true,
  );
  const unchecked = fields.filter((field) =>
    hasAiText(doc.getXmlFragment(field)),
  );
  return { empty, drafting, replacing, unchecked, failed };
}

export interface SectionNote {
  kind: "writing" | "failed" | "suggestions" | "unchecked" | "empty";
  text: string;
}

/** What the outline says about a section, what needs a person first. Nothing: it has its text. */
export function sectionNotes(
  field: PostmortemField,
  states: SectionStates,
  suggestions: number,
): SectionNote[] {
  const notes: SectionNote[] = [];
  const writing = states.drafting.includes(field);
  if (writing) notes.push({ kind: "writing", text: "AI is writing" });
  if (states.failed[field]) notes.push({ kind: "failed", text: "AI failed" });
  if (suggestions > 0) {
    notes.push({
      kind: "suggestions",
      text: suggestions === 1 ? "1 suggestion" : `${suggestions} suggestions`,
    });
  }
  // While it is being written, that it is unchecked or still empty is no news.
  if (!writing && states.unchecked.includes(field)) {
    notes.push({ kind: "unchecked", text: "AI text to check" });
  }
  if (!writing && notes.length === 0 && states.empty.includes(field)) {
    notes.push({ kind: "empty", text: "Empty" });
  }
  return notes;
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

const NOTHING = JSON.stringify({
  empty: [],
  drafting: [],
  replacing: [],
  unchecked: [],
  failed: {},
});
