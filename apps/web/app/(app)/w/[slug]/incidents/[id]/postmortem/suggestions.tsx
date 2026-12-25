"use client";

// Text that agents propose for a section (step 6.5), next to the section, kept live. Adding it is
// two steps: the server records the decision, which only one person can win, and then this
// browser puts the text into the shared document, as the person's own edit.
import {
  POSTMORTEM_SECTION_MAX_SIZE,
  type PostmortemField,
  suggestionBlocks,
} from "@incidex/shared";
import type { Editor } from "@tiptap/core";
import { useMemo, useState } from "react";
import { decidePostmortemSuggestionAction } from "@/actions/postmortem";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { reachable } from "@/lib/reachable";
import type { TimelineRow } from "../live-timeline";
import { ADDS_AI_TEXT } from "../postmortem-marks";
import { suggestionContent, suggestionParts } from "./suggestion-content";

/** A suggestion as JSON carries it: dates as ISO strings. */
export interface SuggestionRow {
  id: string;
  incidentId: string;
  section: PostmortemField;
  text: string;
  createdByName: string;
  createdByType: "human" | "agent";
  createdAt: string;
  updatedAt: string;
}

const decide = reachable(decidePostmortemSuggestionAction);

export function Suggestions({
  slug,
  title,
  rows,
  events,
  editor,
  editable,
  onDecided,
  onStale,
}: {
  slug: string;
  /** The section's. */
  title: string;
  rows: SuggestionRow[];
  events: TimelineRow[];
  editor: Editor | null;
  editable: boolean;
  onDecided: (row: SuggestionRow) => void;
  /** The list may be out of date: fetch it again. */
  onStale: () => void;
}) {
  const [busy, setBusy] = useState(false);
  // Kept here, not in the row: a row goes away as soon as it is decided.
  const [problem, setProblem] = useState<{ message: string; text?: string }>();
  const times = useMemo(
    () => new Map(events.map((event) => [event.id, event.occurredAt])),
    [events],
  );

  async function run(row: SuggestionRow, decision: "accepted" | "dismissed") {
    setProblem(undefined);
    // Before deciding, so a suggestion there is no room for stays.
    if (decision === "accepted" && !(editor && hasRoom(editor, row, times))) {
      setProblem({
        message: `"${title}" has no room for this suggestion. Shorten the section first.`,
      });
      return;
    }
    setBusy(true);
    const form = new FormData();
    form.set("slug", slug);
    form.set("suggestionId", row.id);
    form.set("decision", decision);
    try {
      const { error } = await decide({}, form);
      if (error) {
        setProblem({ message: error });
        onStale();
        return;
      }
      onDecided(row);
      if (decision === "accepted" && !(editor && insert(editor, row, times))) {
        setProblem({
          message:
            "The suggestion was accepted, but its text could not be added here. Copy it into the section:",
          text: row.text,
        });
      }
    } catch {
      setProblem({
        message: "That did not work. Reload the page and look again.",
      });
      onStale();
    } finally {
      setBusy(false);
    }
  }

  if (rows.length === 0 && !problem) return null;
  return (
    <div className="flex flex-col gap-2 text-sm">
      {rows.map((row) => (
        <article
          key={row.id}
          aria-label={`Suggestion for ${title}`}
          className="flex flex-col gap-3 rounded-lg border border-dashed border-agent/50 p-3"
        >
          <p className="flex items-start gap-2 text-[13px] leading-6 text-muted-foreground">
            <Avatar
              id={row.id}
              name={row.createdByName}
              type={row.createdByType}
            />
            <span>
              <span className="font-medium text-foreground">
                {row.createdByName}
              </span>
              {row.createdByType === "agent" && " (agent)"} suggests this text.
              It is not part of the postmortem yet.
            </span>
          </p>
          <Preview text={row.text} times={times} />
          {editable && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={busy || !editor}
                size="sm"
                onClick={() => run(row, "accepted")}
              >
                Add to section
              </Button>
              <Button
                type="button"
                disabled={busy}
                variant="outline"
                size="sm"
                onClick={() => run(row, "dismissed")}
              >
                Dismiss
              </Button>
            </div>
          )}
        </article>
      ))}
      {problem && (
        <div
          role="alert"
          className="rounded-lg bg-destructive-tint px-3 py-2 text-destructive-foreground"
        >
          <p>{problem.message}</p>
          {problem.text && (
            <pre className="whitespace-pre-wrap break-words text-foreground">
              {problem.text}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

function Preview({
  text,
  times,
}: {
  text: string;
  times: ReadonlyMap<string, string>;
}) {
  return (
    <div className="flex flex-col gap-1.5 text-prose wrap-anywhere">
      {suggestionBlocks(text).map((block, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the text of a suggestion never changes
        <p key={i} className={block.type === "bullet" ? "pl-4" : ""}>
          {block.type === "bullet" && "• "}
          {suggestionParts(block, times)
            .map((part) => part.text)
            .join("")}
        </p>
      ))}
    </div>
  );
}

type Times = ReadonlyMap<string, string>;

function hasRoom(editor: Editor, row: SuggestionRow, times: Times): boolean {
  const added = editor.schema.nodeFromJSON({
    type: "doc",
    content: suggestionContent(row.text, times),
  }).content.size;
  return editor.state.doc.content.size + added <= POSTMORTEM_SECTION_MAX_SIZE;
}

/** Adds the text at the end of the section. False if the editor did not take it. */
function insert(editor: Editor, row: SuggestionRow, times: Times): boolean {
  if (editor.isDestroyed) return false;
  const before = editor.state.doc;
  const end = before.content.size;
  return (
    editor
      .chain()
      .command(({ tr }) => {
        tr.setMeta(ADDS_AI_TEXT, true);
        return true;
      })
      .insertContentAt(
        // An empty section has one empty paragraph: the text takes its place.
        editor.isEmpty ? { from: 0, to: end } : end,
        suggestionContent(row.text, times),
      )
      .run() && !editor.state.doc.eq(before)
  );
}
