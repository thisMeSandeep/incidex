// How one incident goes: four moments of the sample incident, each with what Incidex does there.
// Every picture works: it plays once when someone gets to it (use-run.ts), and can be tried.
// The mark beside each is the app's own status ring, which fills up on the way down.
import type { IncidentStatus } from "@incidex/shared";
import type { ReactNode } from "react";
import { StatusGlyph } from "@/components/incident-look";
import { STATUS_CONFIG } from "@/lib/incident-config";
import { DraftCard } from "./draft-card";
import { FixCard } from "./fix-card";
import { LogCard } from "./log-card";
import { NotesCard } from "./notes-card";

export function Story() {
  return (
    <ol className="story relative flex flex-col">
      {/* The timeline that the moments are on. */}
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-2 w-px bg-border mask-b-from-80% max-lg:hidden"
      >
        <span className="story-line block h-full bg-foreground" />
      </span>
      <Moment
        when="14:06"
        status="investigating"
        title="Paste the log, keep the events"
        picture={<LogCard />}
      >
        Incidex reads a log or a chat export and proposes timeline events, each
        with the line it came from. You accept, correct or reject them. Common
        secrets and email addresses are masked before the text goes to an AI
        model.
      </Moment>
      <Moment
        when="14:14"
        status="identified"
        title="Look for the cause together"
        picture={<NotesCard />}
      >
        Everyone types in the same notes and sees the others' cursors. What an
        agent believes goes in a finding of its own, with its evidence and how
        sure it is, so a guess is never taken for a fact.
      </Moment>
      <Moment
        when="15:10"
        status="resolved"
        title="Start the postmortem from the record"
        picture={<DraftCard />}
      >
        AI drafts it from the timeline, the findings and the action items, and
        links what it says to the events. Press an underlined part to check it.
        Text from AI stays marked until a person has been over it.
      </Moment>
      <Moment
        when="Three weeks later"
        title="The fix is there when it breaks again"
        picture={<FixCard />}
      >
        Fixes are saved with their symptoms and root cause. Search finds them by
        their words and by their meaning, for people and for agents. A new
        incident also shows the ones it resembles.
      </Moment>
    </ol>
  );
}

function Moment({
  when,
  status,
  title,
  picture,
  children,
}: {
  when: string;
  /** None: it is over, and the fix is kept. */
  status?: IncidentStatus;
  title: string;
  picture: ReactNode;
  children: ReactNode;
}) {
  return (
    <li className="moment grid gap-x-12 gap-y-7 max-lg:border-t max-lg:py-14 lg:min-h-[92vh] lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {/* Waits in the middle of the screen while the picture goes by. */}
      <div className="moment-text relative flex flex-col gap-3 self-start lg:sticky lg:top-[calc(50vh-7rem)] lg:pb-16 lg:pl-10">
        <p className="flex items-center gap-2 text-sm text-muted-foreground tabular-nums">
          {/* On the line, which it interrupts. */}
          <span className="flex size-4.25 items-center justify-center bg-card lg:absolute lg:left-0 lg:h-7">
            {status ? (
              <StatusGlyph status={status} />
            ) : (
              // The square of the logo: the saved fix.
              <span aria-hidden="true" className="size-2.5 bg-foreground" />
            )}
          </span>
          <span className="font-medium text-foreground">{when}</span>
          {status && STATUS_CONFIG[status].label}
        </p>
        <h3 className="text-2xl leading-tight font-medium tracking-tight text-balance sm:text-[28px]">
          {title}
        </h3>
        <p className="max-w-[52ch] text-base text-pretty text-muted-foreground">
          {children}
        </p>
      </div>
      <div className="rise min-w-0 self-center">{picture}</div>
    </li>
  );
}
