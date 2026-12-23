"use client";

// Asks for an AI draft of the empty sections (step 6.4). The answer is not here: the text appears
// in the sections, for everyone.
import { POSTMORTEM_SECTIONS } from "@incidex/shared";
import { useActionState, useEffect, useState } from "react";
import { draftPostmortemAction } from "@/actions/postmortem";
import { buttonClasses } from "@/components/action-form";
import { reachable } from "@/lib/reachable";

/** A draft starts within a second or two. After this, something is wrong: say so. */
const LATE_MS = 15_000;

const draft = reachable(draftPostmortemAction);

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

  if (drafting) {
    return (
      <p className="text-sm text-zinc-500" role="status">
        AI is writing the empty sections…
      </p>
    );
  }
  if (empty === 0) return null;
  const starting = pending || waiting === "starting";
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="incidentId" value={incidentId} />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={starting}
          className={buttonClasses.primary}
        >
          {starting
            ? "Starting…"
            : empty === POSTMORTEM_SECTIONS.length
              ? "Write a draft with AI"
              : `Write the empty sections with AI (${empty})`}
        </button>
        <span className="text-xs text-zinc-500">
          Uses the timeline, findings and action items; passwords, keys and
          email addresses are masked first. Sections with text are not changed.
        </span>
      </div>
      {!starting && (state.error || waiting === "late") && (
        <p role="alert" className="text-sm text-red-600">
          {state.error ??
            "The draft has not started. It may still appear; otherwise try again in a minute."}
        </p>
      )}
    </form>
  );
}
