"use client";

// Two people type in the notes at the same time, and the visitor can too. Then the agent's
// finding turns from a hypothesis into the root cause, when its evidence is there.
import { userColor } from "@incidex/shared";
import { useEffect, useRef } from "react";
import { Avatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { flash } from "@/lib/use-arrivals";
import { ReplayButton } from "./replay-button";
import { AGENT, MAYA, TOMAS, type Writer } from "./sample";
import { Stage } from "./sample-event";
import { useRun } from "./use-run";

// `from`: Maya starts a little later. Both are typing for most of the time.
const LINES = [
  { writer: TOMAS, text: "Rollback is safe, no tables changed", from: 0 },
  { writer: MAYA, text: "Next: try the retry on staging", from: 9 },
];
const PROVEN = 50;

export function NotesCard() {
  const box = useRef<HTMLElement>(null);
  const finding = useRef<HTMLDivElement>(null);
  const { at, running, start, finish } = useRun(box, PROVEN + 12, 45);
  const proven = at >= PROVEN;
  useEffect(() => {
    if (running && proven) flash(finding.current);
  }, [running, proven]);

  return (
    <Stage
      ref={box}
      label="Shared notes with two people typing, and a finding by an agent"
      footer={
        <>
          What you type stays on this page.
          <ReplayButton
            playing={running}
            about="the typing"
            onClick={running ? finish : start}
          />
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="rounded-xl border bg-card p-4 sm:p-5">
          <p className="text-lg font-medium tracking-tight">Notes</p>
          <ul className="mt-3 flex list-disc flex-col gap-3.5 pl-5 text-[15px] text-prose">
            <li>Only cards. Invoices are paid as usual.</li>
            {LINES.map(({ writer, text, from }) => {
              const typed = Math.max(0, at - from);
              return (
                <li key={writer.id}>
                  {text.slice(0, typed)}
                  <Caret writer={writer} />
                  {/* Keeps its place, so that no line grows. */}
                  <span className="opacity-0">{text.slice(typed)}</span>
                </li>
              );
            })}
            <li>
              <Input
                aria-label="Your line in the notes"
                placeholder="Type a line yourself"
                maxLength={120}
                autoComplete="off"
                className="-my-1.5 -ml-1.5 w-full border-transparent bg-transparent px-1.25 text-[15px] hover:border-input"
              />
            </li>
          </ul>
        </div>
        <div
          ref={finding}
          className="flex gap-3 rounded-xl border bg-card p-4 sm:p-5"
        >
          <Avatar {...AGENT} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex min-h-6 flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
              <span className="text-sm font-medium text-foreground">
                {AGENT.name}
              </span>
              <Badge variant="agent">Agent</Badge>
              {/* Both in one place, as wide as the wider, so that the line never wraps anew. */}
              <span className="grid">
                <Badge
                  className={`col-start-1 row-start-1 ${proven ? "invisible" : ""}`}
                >
                  Hypothesis
                </Badge>
                <Badge
                  variant="success"
                  className={`col-start-1 row-start-1 ${proven ? "" : "invisible"}`}
                >
                  Root cause
                </Badge>
              </span>
              <span className="grid">
                <span
                  className={`col-start-1 row-start-1 ${proven ? "invisible" : ""}`}
                >
                  Medium confidence
                </span>
                <span
                  className={`col-start-1 row-start-1 ${proven ? "" : "invisible"}`}
                >
                  High confidence
                </span>
              </span>
            </div>
            <p>A retry keeps its database connection while it waits.</p>
            <div
              className={`mt-1 rounded-lg bg-background px-3 py-2 ${
                proven
                  ? "transition-[opacity,translate] duration-400 ease-quiet motion-reduce:transition-none"
                  : "translate-y-1.5 opacity-0 motion-reduce:translate-none"
              }`}
            >
              <p className="text-xs text-muted-foreground">Evidence</p>
              <p className="font-mono text-xs leading-5 wrap-anywhere text-prose">
                payments/retry.ts:41 awaits sleep() before release()
              </p>
            </div>
          </div>
        </div>
      </div>
    </Stage>
  );
}

/** Someone else's cursor, with the styles it has in the editor (globals.css). */
function Caret({ writer }: { writer: Writer }) {
  const color = userColor(writer.id);
  return (
    <span
      className="collaboration-carets__caret"
      style={{ borderColor: color }}
    >
      <span
        className="collaboration-carets__label"
        style={{ backgroundColor: color }}
      >
        {writer.name.split(" ")[0]}
      </span>
    </span>
  );
}
