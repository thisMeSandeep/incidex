import type { overview } from "@incidex/core";
import Link from "next/link";
import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";
import { Due } from "./due";
import { MarkDone, TakeCommand } from "./row-actions";

type Waiting = Awaited<ReturnType<typeof overview>>["waiting"];

/** Rows shown before "Show more". */
const FIRST = 6;
const HEADING = "waiting-heading";

/** What this person can move on: incidents nobody leads, their tasks, what agents ask or suggest. */
export function WaitingForYou({
  slug,
  waiting,
  now,
}: {
  slug: string;
  waiting: Waiting;
  now: number;
}) {
  const { incidents, tasks, suggestions, approvals, total } = waiting;
  const today = new Date(now).toISOString().slice(0, 10);
  // Not simply by kind: many small incidents would push an overdue task out of sight.
  const urgent = incidents.filter((i) => i.severity <= "SEV2");
  const minor = incidents.filter((i) => i.severity > "SEV2");
  const due = tasks.filter((t) => t.dueDate !== null && t.dueDate <= today);
  const later = tasks.filter((t) => !due.includes(t));
  const incident = (item: Waiting["incidents"][number]) => (
    <Row
      key={item.id}
      title={<Link href={`/w/${slug}/incidents/${item.id}`}>{item.title}</Link>}
      meta={
        <>
          No commander
          <span aria-hidden="true">·</span>
          {item.severity}
        </>
      }
      action={
        <TakeCommand
          slug={slug}
          incidentId={item.id}
          title={item.title}
          focusId={HEADING}
        />
      }
    />
  );
  const task = (item: Waiting["tasks"][number]) => (
    <Row
      key={item.id}
      title={item.title}
      meta={
        <>
          {item.dueDate && (
            <>
              <Due date={item.dueDate} />
              <span aria-hidden="true">·</span>
            </>
          )}
          <Link
            href={`/w/${slug}/incidents/${item.incidentId}?tab=actions`}
            className="min-w-0 truncate underline decoration-input underline-offset-2 hover:text-foreground"
          >
            {item.incidentTitle}
          </Link>
        </>
      }
      action={
        <MarkDone
          slug={slug}
          actionItemId={item.id}
          title={item.title}
          focusId={HEADING}
        />
      }
    />
  );
  const rows = [
    // First: an agent stopped here, and the answer takes a moment.
    ...approvals.map((a) => (
      <Row
        key={a.id}
        title={`${a.agentName} asks to ${a.action === "resolve_incident" ? "resolve" : "reopen"} an incident`}
        meta={<span className="min-w-0 truncate">{a.incidentTitle}</span>}
        action={
          <Link
            href={`/w/${slug}/incidents/${a.incidentId}`}
            aria-label={`Review the request: ${a.incidentTitle}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Review
          </Link>
        }
      />
    )),
    ...urgent.map(incident),
    ...due.map(task),
    ...suggestions.map((s) => (
      <Row
        key={s.incidentId}
        title={`${s.suggestions === 1 ? "A postmortem suggestion" : `${s.suggestions} postmortem suggestions`}${s.agentNames.length > 0 ? ` from ${s.agentNames.join(", ")}` : ""}`}
        meta={<span className="min-w-0 truncate">{s.incidentTitle}</span>}
        action={
          <Link
            href={`/w/${slug}/incidents/${s.incidentId}/postmortem`}
            aria-label={`Review: ${s.incidentTitle}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Review
          </Link>
        }
      />
    )),
    ...minor.map(incident),
    ...later.map(task),
  ];
  const more = rows.length - FIRST;

  return (
    <section
      aria-labelledby={HEADING}
      className="order-2 rounded-xl border bg-card"
    >
      <h2
        id={HEADING}
        tabIndex={-1}
        className="px-4 py-3 text-base font-semibold outline-hidden"
      >
        Waiting for you{" "}
        <span className="text-sm font-normal text-muted-foreground tabular-nums">
          {total}
        </span>
      </h2>
      {total === 0 ? (
        <p className="border-t px-4 py-4 text-sm text-muted-foreground">
          Nothing. Incidents without a commander, your tasks, and what agents
          ask or suggest show up here.
        </p>
      ) : (
        <ul>{rows.slice(0, FIRST)}</ul>
      )}
      {more > 0 && (
        <details className="group/more flex flex-col">
          <summary className="cursor-pointer border-t px-4 py-3 text-sm text-muted-foreground transition-colors duration-150 ease-quiet hover:text-foreground">
            <span className="group-open/more:hidden">Show {more} more</span>
            <span className="hidden group-open/more:inline">Show fewer</span>
          </summary>
          <ul>{rows.slice(FIRST)}</ul>
          {total > rows.length && (
            <p className="border-t px-4 py-3 text-sm text-muted-foreground">
              The first {rows.length} of {total}.
            </p>
          )}
        </details>
      )}
    </section>
  );
}

function Row({
  title,
  meta,
  action,
}: {
  title: ReactNode;
  meta: ReactNode;
  action: ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 border-t px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="line-clamp-2 text-sm font-medium wrap-anywhere">
          {title}
        </p>
        <p className="flex items-center gap-1.5 text-[13px] whitespace-nowrap text-muted-foreground">
          {meta}
        </p>
      </div>
      {action}
    </li>
  );
}
