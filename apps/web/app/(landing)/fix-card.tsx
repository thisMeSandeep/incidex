"use client";

// Three weeks later: a search finds the saved fix, by its words or by its meaning, and using it
// makes the failing test pass. The visitor picks the words and uses the fix.
import { CheckIcon, SearchIcon, TerminalIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Chip, ChipGroup } from "@/components/chip";
import { Highlight } from "@/components/highlight";
import { Button } from "@/components/ui/button";
import { INCIDENT, TOMAS } from "./sample";
import { Stage } from "./sample-event";
import { useRun } from "./use-run";

const SEARCHES = [
  {
    name: "The error's words",
    query: "timed out waiting for a connection",
    match: "Matches the words",
  },
  {
    // Has no word in common with the solution below.
    name: "Other words",
    query: "requests hang under load",
    match: "Similar in meaning, no shared words",
  },
] as const;
type Search = (typeof SEARCHES)[number];

const TEST = "refunds.test.ts";
const TESTING = 1_000;

export function FixCard() {
  const box = useRef<HTMLElement>(null);
  const [search, setSearch] = useState<Search>(SEARCHES[0]);
  const { query, match } = search;
  // The query is typed, then answered.
  const { at, start, finish } = useRun(box, query.length + 8, 28);
  const found = at >= query.length + 6;
  const [test, setTest] = useState<"fails" | "runs" | "passes">("fails");
  useEffect(() => {
    if (test !== "runs") return;
    const timer = setTimeout(() => setTest("passes"), TESTING);
    return () => clearTimeout(timer);
  }, [test]);

  return (
    <Stage ref={box} label="An agent finds the saved fix while a test fails">
      <ol className="flex flex-col gap-3">
        <Step icon={<TerminalIcon aria-hidden="true" />}>
          <code className="font-mono text-xs leading-6 wrap-anywhere">
            {TEST} failed: timed out waiting for a connection
          </code>
        </Step>
        <Step icon={<SearchIcon aria-hidden="true" />}>
          <code className="block min-h-12 font-mono text-xs leading-6 wrap-anywhere sm:min-h-6">
            search_solutions "{query.slice(0, at)}
            {at >= query.length && '"'}
            <span className="opacity-0">{query.slice(at)}</span>
          </code>
          <div className="mt-1.5">
            <ChipGroup label="Search with">
              {SEARCHES.map((one) => (
                <Chip
                  key={one.query}
                  pressed={one === search}
                  onClick={() => {
                    setSearch(one);
                    setTest("fails");
                    start();
                  }}
                >
                  {one.name}
                </Chip>
              ))}
            </ChipGroup>
          </div>
        </Step>
        <li
          className={`rounded-xl border p-4 transition-colors duration-300 ease-quiet sm:ml-9 sm:p-5 ${found ? "bg-card" : "border-dashed"}`}
        >
          {/* Its place is there from the start; the answer comes into it. */}
          <div
            className={
              found
                ? "transition-[opacity,translate] duration-400 ease-quiet motion-reduce:transition-none"
                : "translate-y-2 opacity-0 motion-reduce:translate-none"
            }
          >
            <p role="status" className="mb-2 text-[13px] text-muted-foreground">
              {found && match}
              {!found && <span aria-hidden="true">Searching</span>}
            </p>
            <p className="text-lg leading-snug font-medium tracking-tight">
              Release the connection before a retry waits
            </p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              Recorded by {TOMAS.name}, from “{INCIDENT}”
            </p>
            <dl className="mt-4 grid gap-x-4 gap-y-0.5 sm:grid-cols-[6rem_minmax(0,1fr)] sm:gap-y-2.5">
              <dt className="text-muted-foreground">Symptoms</dt>
              <dd>
                <Highlight
                  text="Orders timed out waiting for a connection."
                  search={query}
                />
              </dd>
              <dt className="text-muted-foreground max-sm:mt-2.5">Fix</dt>
              <dd>
                Give the connection back first, and take a new one for the next
                try.
              </dd>
            </dl>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3.5 text-[13px] text-muted-foreground">
              <span className="tabular-nums">
                Used on{" "}
                <span
                  key={test === "passes" ? 2 : 1}
                  className={`inline-block ${test === "passes" ? "transition-[opacity,translate] duration-200 ease-quiet starting:translate-y-2 starting:opacity-0 motion-reduce:transition-none" : ""}`}
                >
                  {test === "passes" ? "2 incidents" : "1 incident"}
                </span>
              </span>
              <Button
                variant="outline"
                size="sm"
                className="text-foreground aria-disabled:cursor-default"
                // Not `disabled`: that would drop the keyboard's focus.
                aria-disabled={test === "runs"}
                onClick={() => {
                  if (test === "runs") return;
                  finish();
                  setTest(test === "passes" ? "fails" : "runs");
                }}
              >
                {/* As wide as the longest, so the button does not change size. */}
                <span className="grid">
                  {["Used this fix", "Testing", "Start again"].map(
                    (label, i) => (
                      <span
                        key={label}
                        className={`col-start-1 row-start-1 ${i === ["fails", "runs", "passes"].indexOf(test) ? "" : "invisible"}`}
                      >
                        {label}
                      </span>
                    ),
                  )}
                </span>
              </Button>
            </div>
          </div>
        </li>
        <Step
          icon={
            test === "passes" ? (
              <CheckIcon
                aria-hidden="true"
                className="text-success transition-[scale] duration-200 ease-quiet starting:scale-50 motion-reduce:transition-none"
              />
            ) : (
              <XIcon
                aria-hidden="true"
                className={
                  test === "fails"
                    ? "text-destructive"
                    : "text-muted-foreground"
                }
              />
            )
          }
        >
          <code
            role="status"
            className="block font-mono text-xs leading-6 wrap-anywhere"
          >
            {TEST}{" "}
            {
              {
                fails: "still fails",
                runs: "is running",
                passes: "passes",
              }[test]
            }
          </code>
        </Step>
      </ol>
    </Stage>
  );
}

function Step({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-6 shrink-0 items-center justify-center rounded-md border bg-card [&_svg]:size-3.5">
        {icon}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </li>
  );
}
