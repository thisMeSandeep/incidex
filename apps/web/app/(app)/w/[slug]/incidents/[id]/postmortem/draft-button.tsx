"use client";

// Asks for an AI draft: of every empty section (step 6.4), or of one section, which replaces its
// text or tries again after a failure (6.5). The answer is not here: the text, or the failure,
// appears in the section, for everyone.
import {
  type DraftFailure,
  POSTMORTEM_DRAFTS,
  POSTMORTEM_SECTIONS,
  type PostmortemField,
} from "@incidex/shared";
import { useActionState, useEffect, useState } from "react";
import { draftPostmortemAction } from "@/actions/postmortem";
import { useConfirm } from "@/components/confirm";
import { Button } from "@/components/ui/button";
import { reachable } from "@/lib/reachable";
import { useLive } from "../live-connection";

/** A draft starts within a second or two. After this, something is wrong: say so. */
const LATE_MS = 15_000;

const draft = reachable(draftPostmortemAction);

/** The form's action, whether the draft is about to start, and what went wrong if it did not. */
function useDraftRequest(drafting: boolean) {
  const [state, action, pending] = useActionState(draft, {});
  const [waiting, setWaiting] = useState<"no" | "starting" | "late">("no");

  useEffect(() => {
    if (!state.ok) return;
    setWaiting("starting");
    const timer = setTimeout(
      () => setWaiting((now) => (now === "starting" ? "late" : now)),
      LATE_MS,
    );
    return () => clearTimeout(timer);
  }, [state]);
  useEffect(() => {
    if (drafting) setWaiting("no");
  }, [drafting]);

  const starting = pending || waiting === "starting";
  const problem = starting
    ? undefined
    : (state.error ??
      (waiting === "late"
        ? "The draft has not started. It may still appear; otherwise try again in a minute."
        : undefined));
  return { action, starting, problem };
}

export function DraftButton({
  slug,
  incidentId,
  empty,
  drafting,
}: {
  slug: string;
  incidentId: string;
  /** How many sections are empty. */
  empty: number;
  drafting: boolean;
}) {
  const { action, starting, problem } = useDraftRequest(drafting);

  if (drafting) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        AI is writing…
      </p>
    );
  }
  if (empty === 0) return null;
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="incidentId" value={incidentId} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={starting}>
          {starting
            ? "Starting…"
            : empty === POSTMORTEM_SECTIONS.length
              ? "Write a draft with AI"
              : `Write the empty sections with AI (${empty})`}
        </Button>
        <span className="text-xs text-muted-foreground">
          Uses the timeline, findings and action items; passwords, keys and
          email addresses are masked first. Sections with text are not changed.
        </span>
      </div>
      {problem && (
        <p role="alert" className="text-sm text-destructive-foreground">
          {problem}
        </p>
      )}
    </form>
  );
}

const FAILED: Record<DraftFailure, string> = {
  unavailable:
    "AI could not write this section: the AI service did not answer, or stopped halfway.",
  misconfigured:
    "AI could not write this section: the AI service refused this server's settings. Trying again helps only once whoever runs Incidex has fixed them.",
};

/** One section's draft: write it, write it again, or see that it failed and try again. */
export function SectionDraft({
  slug,
  incidentId,
  field,
  title,
  empty,
  failed,
  drafting,
  canAsk,
  losesText,
}: {
  slug: string;
  incidentId: string;
  field: PostmortemField;
  title: string;
  empty: boolean;
  failed?: DraftFailure;
  /** A draft of any section is running: one at a time. */
  drafting: boolean;
  /** Everyone sees a failure; only writers can ask. */
  canAsk: boolean;
  /** Whether the section holds text that a person wrote or checked. */
  losesText: () => boolean;
}) {
  const { doc } = useLive();
  const { dialog, askBeforeSubmit } = useConfirm();
  const { action, starting, problem } = useDraftRequest(drafting);
  if (!failed && !canAsk) return null;
  return (
    <>
      <form
        action={action}
        className="flex flex-wrap items-center gap-2 text-sm"
        onSubmit={(event) => {
          if (losesText()) {
            askBeforeSubmit(event, {
              title: `Replace the text of "${title}"?`,
              description:
                "AI writes a new version. The text there now is removed when the new one is complete, and cannot be brought back.",
              action: "Replace",
            });
          }
        }}
      >
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="incidentId" value={incidentId} />
        <input type="hidden" name="section" value={field} />
        {failed && !starting && (
          <p role="alert" className="w-full text-destructive-foreground">
            {FAILED[failed]}
            {!empty && " The text has not changed."}
          </p>
        )}
        {canAsk && (
          <Button
            type="submit"
            disabled={starting || drafting}
            aria-label={`${failed ? "Try again" : empty ? "Write with AI" : "Regenerate with AI"}: ${title}`}
            variant="outline"
            size="sm"
          >
            {starting
              ? "Starting…"
              : failed
                ? "Try again"
                : empty
                  ? "Write with AI"
                  : "Regenerate with AI"}
          </Button>
        )}
        {canAsk && failed && !starting && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => doc?.getMap(POSTMORTEM_DRAFTS).delete(field)}
          >
            Dismiss
          </Button>
        )}
        {problem && (
          <p role="alert" className="w-full text-destructive-foreground">
            {problem}
          </p>
        )}
      </form>
      {dialog}
    </>
  );
}
