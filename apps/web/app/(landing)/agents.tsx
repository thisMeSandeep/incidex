import { UserIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { Logo } from "@/components/logo";
import { Ring } from "@/components/ring";
import { agentSetups, TOKEN_PLACEHOLDER } from "@/lib/agent-setup";
import {
  FindingDrawing,
  IncidentDrawing,
  SearchDrawing,
  SolutionDrawing,
  SuggestionDrawing,
  TimelineDrawing,
} from "./tool-drawings";
import { ToolTile } from "./tool-tile";
import { TwoTone } from "./two-tone";

// Names as in apps/mcp/src/tools.
const TOOLS = [
  {
    name: "search_solutions",
    does: "Looks for a known fix before it starts debugging",
    drawing: <SearchDrawing />,
  },
  {
    name: "create_incident",
    does: "Opens an incident that people should know about",
    drawing: <IncidentDrawing />,
  },
  {
    name: "add_timeline_event",
    does: "Writes down what it did and saw, as it works",
    drawing: <TimelineDrawing />,
  },
  {
    name: "add_finding",
    does: "Records a suspicion or the root cause, with evidence",
    drawing: <FindingDrawing />,
  },
  {
    name: "record_solution",
    does: "Saves the fix once it has worked",
    drawing: <SolutionDrawing />,
  },
  {
    name: "suggest_postmortem_section",
    does: "Proposes text for a person to accept",
    drawing: <SuggestionDrawing />,
  },
];

const FOR_PEOPLE = [
  "Resolving or reopening an incident",
  "Deleting anything",
  "Changing what someone else wrote on the timeline",
];

/** The real command, with a stand-in for what only the Agents page knows. In parts, so that a
    line breaks before an option and not inside its dashes. */
const command = agentSetups("<address>", TOKEN_PLACEHOLDER)
  .find(({ id }) => id === "claude")
  ?.text.split(/(?= --)/);

export function Agents() {
  return (
    <div className="flex flex-col gap-16 lg:gap-24">
      <div>
        <div className="rise grid items-end gap-x-12 gap-y-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <TwoTone
            id="agents-title"
            title="Connect your agent"
            rest="with one command"
          />
          <p className="max-w-[52ch] text-base text-pretty text-muted-foreground">
            Incidex is also an MCP server. Add an agent in your workspace,
            create its token, and the Agents page gives you this line to paste.
          </p>
        </div>
        <Terminal />
        <p className="mt-5 text-sm text-pretty text-muted-foreground">
          Every agent has a name and a token of its own, to read only or to read
          and write. Revoke the token and the agent is out.
        </p>
      </div>
      <div>
        <h3 className="rise text-2xl font-medium tracking-tight sm:text-[28px]">
          What an agent does by itself
        </h3>
        <ul className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {TOOLS.map(({ name, does, drawing }) => (
            <ToolTile
              key={name}
              className="tile rise relative flex rounded-2xl border p-5 max-sm:items-center max-sm:gap-5 sm:flex-col"
            >
              <div className="flex items-center justify-center max-sm:w-22 max-sm:shrink-0 sm:flex-1 sm:py-8 lg:py-11">
                {drawing}
              </div>
              <div className="min-w-0">
                <code className="font-mono text-xs font-medium sm:text-[13px]">
                  {/* On a narrow phone it breaks after a "_". */}
                  {name.split(/(?<=_)/).map((word) => (
                    <Fragment key={word}>
                      {word}
                      <wbr />
                    </Fragment>
                  ))}
                </code>
                <p className="mt-1 text-sm text-pretty text-muted-foreground">
                  {does}
                </p>
              </div>
            </ToolTile>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="rise text-2xl font-medium tracking-tight sm:text-[28px]">
          What stays with people
        </h3>
        <ul className="mt-6 grid gap-x-3 lg:grid-cols-3">
          {FOR_PEOPLE.map((what) => (
            <li
              key={what}
              className="rise flex items-baseline gap-2.5 border-t py-4 text-base text-pretty"
            >
              <UserIcon
                aria-hidden="true"
                className="size-4 shrink-0 translate-y-0.5 text-person"
              />
              {what}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** The command in a terminal, on the folds of the ring seen from close by. */
function Terminal() {
  return (
    <div className="stage rise relative isolate mt-10 overflow-clip rounded-[20px] border bg-background px-4 py-12 [--low:0] [--u:40px] sm:px-10 sm:py-18 sm:[--low:3] sm:[--u:56px] lg:mt-14 lg:rounded-[28px] lg:py-24 lg:[--low:3.5] lg:[--u:70px]">
      {/* Its centre is --low units below the frame and its gap out of sight, so the folds go
          over the window from side to side. */}
      <Ring className="sway top-[calc(100%+(var(--low)-16)*var(--u))] left-[calc(50%-16*var(--u))] rotate-[115deg]" />
      <div className="mx-auto max-w-[800px] rounded-[20px] border bg-card p-1.5">
        <div className="flex items-center justify-between px-4 pt-2 pb-3 text-[13px] text-muted-foreground">
          <Logo className="h-4 text-foreground" />
          Terminal
        </div>
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 rounded-[14px] border bg-background p-4 font-mono text-[13px] leading-6 sm:p-5">
          <Line number={1}>
            <span className="text-muted-foreground">
              # Once, in your project
            </span>
          </Line>
          <Line number={2}>
            {command?.map((part) => (
              <span key={part} className="inline-block max-w-full">
                {part}
              </span>
            ))}
          </Line>
          <Line number={3} />
          <Line number={4}>
            <span className="text-muted-foreground"># Then ask</span>
          </Line>
          <Line number={5}>
            claude "Card payments time out at checkout. Look for a known fix,
            and open an incident if there is none."
          </Line>
        </div>
      </div>
    </div>
  );
}

function Line({ number, children }: { number: number; children?: ReactNode }) {
  return (
    <>
      <span
        aria-hidden="true"
        className="text-right text-faint select-none tabular-nums"
      >
        {number}
      </span>
      <code className="whitespace-pre-wrap text-prose wrap-anywhere">
        {children}
      </code>
    </>
  );
}
