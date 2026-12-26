"use client";

// Pasted log lines and the events found in them. Reading goes down the lines, and an event comes
// out of the line it is about; then the visitor decides on each, as in the app.
import type { TimelineEventType } from "@incidex/shared";
import { CheckIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ReplayButton } from "./replay-button";
import { EventKind, Stage } from "./sample-event";
import { useRun } from "./use-run";

const LOG: {
  line: string;
  event?: { type: TimelineEventType; body: string };
}[] = [
  {
    line: "14:01:12 deploy 4f2c1e finished on 6 servers",
    event: { type: "action", body: "Deploy 4f2c1e finished on all 6 servers." },
  },
  { line: "14:01:58 GET /health 200 3ms" },
  {
    line: "14:02:31 checkout: payment timed out after 30000ms",
    event: {
      type: "detection",
      body: "Card payments start to time out after 30 seconds.",
    },
  },
  { line: "14:02:32 GET /health 200 2ms" },
  { line: "14:02:33 GET /cart 200 41ms" },
  {
    line: "14:02:40 pool: 20 of 20 connections in use, 148 waiting",
    event: {
      type: "finding",
      body: "No database connection is free, and 148 requests wait for one.",
    },
  },
];
const FOUND = LOG.filter(({ event }) => event).length;

type Decision = "accepted" | "rejected";

export function LogCard() {
  const box = useRef<HTMLElement>(null);
  const { at, running, start, finish } = useRun(box, LOG.length, 260);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  // The pressed button goes away, so its row's next one takes the focus.
  const [focusOn, setFocusOn] = useState<{ line: string }>();
  useEffect(() => {
    if (!focusOn) return;
    [...(box.current?.querySelectorAll<HTMLElement>("[data-line]") ?? [])]
      .find((row) => row.dataset.line === focusOn.line)
      ?.querySelector("button")
      ?.focus();
  }, [focusOn]);

  function decide(line: string, decision?: Decision) {
    finish();
    const { [line]: _, ...others } = decisions;
    setDecisions(decision ? { ...others, [line]: decision } : others);
    setFocusOn({ line });
  }

  const made = Object.values(decisions);
  const accepted = made.filter((one) => one === "accepted").length;
  const left = FOUND - made.length;

  return (
    <Stage
      ref={box}
      label="Log lines, and the timeline events found in them"
      footer={
        <>
          <span role="status">
            {running
              ? "Reading the log"
              : [
                  accepted > 0 && `${accepted} added to the timeline`,
                  left > 0 && `${left} to decide`,
                  left + accepted === 0 && "None kept",
                ]
                  .filter(Boolean)
                  .join(", ")}
          </span>
          <ReplayButton
            playing={running}
            about="reading the log"
            onClick={() => {
              if (running) return finish();
              setDecisions({});
              start();
            }}
          />
        </>
      }
    >
      <ol className="flex flex-col gap-1.5">
        {LOG.map(({ line, event }, i) => {
          const decision = decisions[line];
          const read = at > i;
          const reading = running && at === i;
          return (
            <li
              key={line}
              data-line={line}
              className="grid items-center sm:grid-cols-[minmax(0,1fr)_1.25rem_minmax(0,1.1fr)]"
            >
              <code
                className={`flex gap-3 rounded-lg px-2.5 py-1.5 font-mono text-xs leading-5 transition-colors duration-150 ease-quiet wrap-anywhere ${
                  reading || (read && event && decision !== "rejected")
                    ? "bg-secondary-hover text-foreground"
                    : "text-muted-foreground"
                }`}
              >
                <span aria-hidden="true" className="w-2 shrink-0 text-right">
                  {i + 1}
                </span>
                <span>{line}</span>
              </code>
              {event && (
                <>
                  {/* From the line to its event: across, or down on a phone. */}
                  <span
                    aria-hidden="true"
                    className={`h-2 w-px justify-self-center transition-[scale,background-color] duration-250 ease-quiet motion-reduce:transition-none sm:h-px sm:w-full sm:origin-left ${
                      decision === "accepted" ? "bg-success" : "bg-faint"
                    } ${read && decision !== "rejected" ? "" : "scale-0"}`}
                  />
                  <div
                    className={`rounded-lg border px-3 py-2.5 transition-colors duration-300 ease-quiet ${read ? "bg-card" : "border-dashed"}`}
                  >
                    {/* Its place is there from the start; what was found comes into it. */}
                    <div
                      className={`flex flex-col gap-1 ${
                        read
                          ? "transition-[opacity,translate] duration-400 ease-quiet motion-reduce:transition-none"
                          : "-translate-x-2 opacity-0 motion-reduce:translate-none"
                      }`}
                    >
                      <EventKind type={event.type} />
                      <p
                        className={`text-pretty transition-colors duration-150 ease-quiet ${decision === "rejected" ? "text-muted-foreground line-through" : ""}`}
                      >
                        {event.body}
                      </p>
                      {/* As high with a decision as without one. */}
                      <div className="mt-1 flex min-h-7.5 items-center gap-1.5 text-[13px] pointer-coarse:min-h-11">
                        {decision ? (
                          <>
                            {decision === "accepted" ? (
                              <CheckIcon
                                aria-hidden="true"
                                className="size-4 text-success transition-[scale] duration-200 ease-quiet starting:scale-50 motion-reduce:transition-none"
                              />
                            ) : (
                              <XIcon
                                aria-hidden="true"
                                className="size-4 text-muted-foreground"
                              />
                            )}
                            <span className="font-medium text-muted-foreground">
                              {decision === "accepted"
                                ? "Accepted"
                                : "Rejected"}
                            </span>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => decide(line)}
                            >
                              Undo<span className="sr-only"> {event.body}</span>
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => decide(line, "accepted")}
                            >
                              Accept
                              <span className="sr-only"> {event.body}</span>
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => decide(line, "rejected")}
                            >
                              Reject
                              <span className="sr-only"> {event.body}</span>
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </Stage>
  );
}
