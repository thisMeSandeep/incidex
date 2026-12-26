"use client";

// A postmortem draft whose statements lead to the events they come from. The draft is written
// word by word, and each link brings up its event as it appears; press one to see it again.
import { CheckIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ReplayButton } from "./replay-button";
import { EVENTS, type SampleEventId } from "./sample";
import { EventHead, Stage } from "./sample-event";
import { useRun } from "./use-run";

const DRAFT: { text: string; event?: SampleEventId }[] = [
  { text: "For 17 minutes, " },
  { text: "one in five card payments failed", event: "alert" },
  { text: ". A deploy had added a retry that " },
  { text: "kept its database connection while it waited", event: "cause" },
  {
    text: ", so new payments found none free. Payments recovered once the deploy was ",
  },
  { text: "rolled back on every server", event: "rollback" },
  { text: "." },
];
// Every part with its words (each with the space after it) and how many come before it.
const PARTS = DRAFT.map((part, i) => ({
  ...part,
  words: words(part.text),
  before: DRAFT.slice(0, i).flatMap(({ text }) => words(text)).length,
}));
const WORDS = PARTS.flatMap((part) => part.words).length;

function words(text: string) {
  return text.match(/\S+\s*/g) ?? [];
}

export function DraftCard() {
  const box = useRef<HTMLElement>(null);
  // A few steps more than words, to read the last event before it is over.
  const { at, running, start, finish } = useRun(box, WORDS + 6, 55);
  const [chosen, setChosen] = useState<SampleEventId>("rollback");
  const [checked, setChecked] = useState(false);
  const card = useId();
  // While it is written: the event of the last link that has begun, if any.
  const open = running
    ? PARTS.findLast((part) => part.event && at > part.before)?.event
    : chosen;
  const event = EVENTS.find(({ id }) => id === open) ?? EVENTS[0];

  return (
    <Stage
      ref={box}
      label="A postmortem draft with links to timeline events"
      footer={
        <>
          <Button
            variant="outline"
            size="sm"
            className="text-foreground"
            onClick={() => {
              finish();
              setChecked(!checked);
            }}
          >
            {!checked && <CheckIcon aria-hidden="true" />}
            {checked ? "Undo" : "Mark as checked"}
          </Button>
          <ReplayButton
            playing={running}
            about="writing the draft"
            onClick={() => {
              if (running) return finish();
              setChecked(false);
              setChosen("rollback");
              start();
            }}
          />
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="rounded-xl border bg-card p-4 sm:p-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-lg font-medium tracking-tight">Summary</p>
            <span role="status">
              <Badge variant={checked ? "success" : "agent"}>
                {checked ? "Checked" : "AI text to check"}
              </Badge>
            </span>
          </div>
          <p className="text-[15px] leading-[1.75] text-prose">
            {PARTS.map(({ text, words, before, event: id }) => {
              // Each word comes in softly, in the place that was kept for it.
              const pieces = words.map((word, i) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: the words of one fixed text
                  key={i}
                  className={`transition-[opacity,background-color] duration-300 ease-out motion-reduce:transition-none ${checked ? "" : "ai-generated"} ${at > before + i ? "" : "opacity-0"}`}
                >
                  {word}
                </span>
              ));
              if (!id) return <span key={text}>{pieces}</span>;
              return (
                // A link, not a button: it wraps between words like the text around it.
                <a
                  key={text}
                  href={`#${card}`}
                  aria-current={id === open}
                  onClick={(click) => {
                    click.preventDefault();
                    finish();
                    setChosen(id);
                  }}
                  className={`text-link underline underline-offset-[0.2em] ${id === open ? "decoration-solid decoration-2" : "decoration-dotted"}`}
                >
                  {pieces}
                </a>
              );
            })}
          </p>
        </div>
        {/* Room for the longest event, so the page below stays where it is. */}
        <div
          id={card}
          aria-live={running ? "off" : "polite"}
          className="min-h-30 rounded-xl border bg-card p-4 sm:min-h-22"
        >
          {/* A new element for each event, so that each one comes in. */}
          <div
            key={open ?? "none"}
            className={`flex gap-3 transition-[opacity,translate] duration-200 ease-quiet motion-reduce:transition-none ${
              open ? "starting:translate-y-1.5 starting:opacity-0" : "opacity-0"
            }`}
          >
            <Avatar {...event.writer} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <EventHead
                writer={event.writer}
                type={event.type}
                time={event.time}
              />
              <p className="text-pretty">{event.body}</p>
            </div>
          </div>
        </div>
      </div>
    </Stage>
  );
}
