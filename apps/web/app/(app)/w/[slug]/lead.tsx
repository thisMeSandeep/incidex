import type { overview } from "@incidex/core";
import { INCIDENT_STATUSES } from "@incidex/shared";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Age } from "@/components/age";
import { Avatar } from "@/components/avatar";
import { SeverityBadge, StatusGlyph } from "@/components/incident-look";
import { buttonVariants } from "@/components/ui/button";
import { ago, duration, longDuration } from "@/lib/duration";
import { STATUS_CONFIG } from "@/lib/incident-config";
import { EVENT_VERBS } from "./activity";
import { TakeCommand } from "./row-actions";

type Overview = Awaited<ReturnType<typeof overview>>;

const TITLE = "lead-title";

function LeadCard({ children }: { children: ReactNode }) {
  return (
    <section
      aria-labelledby={TITLE}
      className="flex flex-col gap-6 rounded-xl border bg-card p-5 @xl:p-7"
    >
      {children}
    </section>
  );
}

const titleClass =
  "text-[22px] leading-tight font-medium tracking-tight text-balance wrap-anywhere @xl:text-[28px]";

/** The open incident that matters most, with enough of its story to know where it stands. */
export function LeadIncident({
  slug,
  lead,
  canCommand,
  now,
}: {
  slug: string;
  lead: NonNullable<Overview["lead"]>;
  canCommand: boolean;
  now: number;
}) {
  const href = `/w/${slug}/incidents/${lead.id}`;
  const { finding, workingAgents } = lead;
  const at = INCIDENT_STATUSES.indexOf(lead.status);
  return (
    <LeadCard>
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-muted-foreground">
          <SeverityBadge severity={lead.severity} />
          <Age
            value={lead.startedAt}
            text={`Open for ${duration(now - lead.startedAt.getTime())}`}
          />
          {workingAgents.length > 0 && (
            <span className="flex min-w-0 items-center gap-2 text-agent-foreground">
              <Avatar id={null} name={workingAgents[0] ?? ""} type="agent" />
              <span className="min-w-0 wrap-anywhere">
                {workingAgents.join(", ")}{" "}
                {workingAgents.length === 1 ? "is" : "are"} working
              </span>
            </span>
          )}
        </div>
        <h2 id={TITLE} className={titleClass}>
          <Link id={`incident-${lead.id}`} href={href}>
            {lead.title}
          </Link>
        </h2>
        {lead.excerpt && (
          <p className="line-clamp-3 max-w-prose wrap-anywhere text-muted-foreground">
            {lead.excerpt}
          </p>
        )}
      </div>

      <ol
        aria-label="Status"
        className="grid grid-cols-4 gap-1.5 text-xs text-muted-foreground"
      >
        {INCIDENT_STATUSES.map((status, step) => (
          <li
            key={status}
            aria-current={step === at ? "step" : undefined}
            className="flex min-w-0 flex-col gap-2 aria-[current]:font-medium aria-[current]:text-foreground"
          >
            <span
              aria-hidden="true"
              className={`h-1 rounded-full ${step <= at ? "bg-foreground" : "bg-secondary-hover"}`}
            />
            <span className="truncate">{STATUS_CONFIG[status].label}</span>
          </li>
        ))}
      </ol>

      {finding && (
        <div className="flex flex-col gap-0.5 rounded-lg bg-background px-4 py-3.5">
          <p className="text-xs text-muted-foreground">
            {finding.kind === "root_cause" ? "Root cause" : "Possible cause"},{" "}
            {finding.confidence} confidence
          </p>
          <p className="line-clamp-4 text-sm wrap-anywhere">
            {finding.statement}
          </p>
        </div>
      )}

      {lead.events.length > 0 && (
        <ol aria-label="Latest events">
          {lead.events.map((event) => (
            <li
              key={event.id}
              className="group relative flex gap-3 pb-4.5 text-[13px] last:pb-0"
            >
              {/* Joins the avatars into one line of events. */}
              <span
                aria-hidden="true"
                className="absolute top-7 bottom-1 left-3 w-px bg-input group-last:hidden"
              />
              <Avatar
                id={event.createdById}
                name={event.createdByName}
                type={event.createdByType}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5">
                <p className="wrap-anywhere text-muted-foreground">
                  <span className="font-medium text-foreground">
                    {event.createdByName}
                  </span>
                  {event.createdByType === "agent" && (
                    <span className="sr-only"> (agent)</span>
                  )}{" "}
                  {EVENT_VERBS[event.eventType]}
                </p>
                <p className="line-clamp-3 text-sm wrap-anywhere text-prose">
                  {event.text}
                </p>
              </div>
              <Age
                value={event.occurredAt}
                text={ago(event.occurredAt, now)}
                className="pt-0.5 text-xs text-muted-foreground"
              />
            </li>
          ))}
        </ol>
      )}

      <Footer
        text={
          <>
            <Avatar id={lead.commanderId} name={lead.commanderName} />
            <span className="min-w-0 wrap-anywhere">
              {lead.commanderName
                ? `${lead.commanderName} is the commander`
                : "No commander"}
            </span>
          </>
        }
      >
        {!lead.commanderName && canCommand && (
          <TakeCommand
            slug={slug}
            incidentId={lead.id}
            title={lead.title}
            focusId={`incident-${lead.id}`}
          />
        )}
        <Link
          href={href}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Open incident
          <ArrowRightIcon aria-hidden="true" />
        </Link>
      </Footer>
    </LeadCard>
  );
}

/** Nothing is open: since when, and the last incident, whose lessons are still fresh. */
export function AllClear({
  slug,
  last,
  toReview,
  now,
}: {
  slug: string;
  last: Overview["resolved"][number];
  /** Its postmortem has suggestions this person can decide on. */
  toReview: boolean;
  now: number;
}) {
  const { startedAt, resolvedAt, commanderName } = last;
  if (!resolvedAt) return null; // Never: a resolved incident has it (a CHECK in the database).
  const since = longDuration(now - resolvedAt.getTime());
  const took = duration(resolvedAt.getTime() - startedAt.getTime());
  return (
    <LeadCard>
      <div className="flex flex-col gap-2.5">
        <p className="flex items-center gap-2.5 text-[13px] text-muted-foreground">
          <StatusGlyph status="resolved" />
          Nothing is open
        </p>
        <h2 id={TITLE} className={titleClass}>
          {since ? `All clear for ${since}` : "All clear"}
        </h2>
        <p className="max-w-prose wrap-anywhere text-muted-foreground">
          The last incident was “{last.title}”.{" "}
          {commanderName
            ? `${commanderName} led it and it took ${took}.`
            : `It took ${took}.`}
        </p>
      </div>
      <Footer text={toReview && "Its postmortem has suggestions to review."}>
        <Link
          href={`/w/${slug}/incidents/${last.id}/postmortem`}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Open postmortem
        </Link>
      </Footer>
    </LeadCard>
  );
}

function Footer({ text, children }: { text: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5 text-[13px] text-muted-foreground">
      {text && <div className="flex min-w-0 items-center gap-2">{text}</div>}
      <div className="flex flex-wrap items-center gap-2 text-foreground">
        {children}
      </div>
    </div>
  );
}
