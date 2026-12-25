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
import {
  LoaderCircleIcon,
  SparklesIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { type ReactNode, useActionState, useEffect, useState } from "react";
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
  /** How many are being written. */
  drafting: number;
}) {
  const { action, starting, problem } = useDraftRequest(drafting > 0);

  if (drafting > 0) {
    return (
      <p
        className="flex items-center gap-2 rounded-xl bg-agent-tint px-4 py-3 text-sm text-agent-foreground"
        role="status"
      >
        <LoaderCircleIcon
          aria-hidden="true"
          className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
        />
        AI is writing {drafting === 1 ? "1 section" : `${drafting} sections`}…
      </p>
    );
  }
  if (empty === 0) return null;
  const all = empty === POSTMORTEM_SECTIONS.length;
  return (
    <form
      action={action}
      className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3 @xl:px-5"
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="incidentId" value={incidentId} />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <p className="min-w-0 flex-1 basis-72 text-[13px] text-pretty text-muted-foreground">
          AI drafts from the timeline, findings and action items. Passwords,
          keys and email addresses are masked first, and sections with text are
          not changed.
        </p>
        <Button
          type="submit"
          disabled={starting}
          variant={all ? "default" : "outline"}
        >
          <SparklesIcon aria-hidden="true" />
          {starting
            ? "Starting…"
            : all
              ? "Write a draft with AI"
              : `Write the empty sections with AI (${empty})`}
        </Button>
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

/** A section's heading and its draft: write it, write it again, or see that it failed. */
export function SectionDraft({
  slug,
  incidentId,
  field,
  title,
  heading,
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
  heading: ReactNode;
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
        {heading}
        {canAsk && (!failed || starting) && (
          <Button
            type="submit"
            disabled={starting || drafting}
            aria-label={`${empty ? "Write with AI" : "Regenerate with AI"}: ${title}`}
            variant="ghost"
            size="sm"
          >
            <SparklesIcon aria-hidden="true" />
            {starting ? "Starting…" : empty ? "Write with AI" : "Regenerate"}
          </Button>
        )}
        {failed && !starting && (
          <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-destructive-tint px-3 py-2 text-[13px]">
            <p
              role="alert"
              className="flex min-w-0 flex-1 basis-60 items-start gap-2 text-destructive-foreground"
            >
              <TriangleAlertIcon
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              />
              <span>
                {FAILED[failed]}
                {!empty && " The text has not changed."}
              </span>
            </p>
            {canAsk && (
              <span className="flex gap-2">
                <Button
                  type="submit"
                  disabled={drafting}
                  aria-label={`Try again: ${title}`}
                  variant="outline"
                  size="sm"
                >
                  Try again
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Dismiss the failed draft: ${title}`}
                  onClick={() => doc?.getMap(POSTMORTEM_DRAFTS).delete(field)}
                >
                  Dismiss
                </Button>
              </span>
            )}
          </div>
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
