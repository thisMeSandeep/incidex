import type { Activity } from "@incidex/core";
import Link from "next/link";
import { Age } from "@/components/age";
import { Avatar } from "@/components/avatar";
import { ago } from "@/lib/duration";

/** "took action", then "on" and the incident where that is not clear already. */
export const EVENT_VERBS = {
  detection: "noticed a problem",
  action: "took action",
  finding: "noted something",
  communication: "posted an update",
} as const;

function verb(row: Activity) {
  if (row.kind === "incident") return "opened";
  if (row.kind === "solution") {
    return row.incidentTitle ? "recorded a fix for" : "recorded a fix";
  }
  if (row.kind === "finding") {
    return row.findingKind === "root_cause"
      ? "named the root cause of"
      : "suspects a cause of";
  }
  return row.eventType ? `${EVENT_VERBS[row.eventType]} on` : "wrote on";
}

export function RecentActivity({
  slug,
  title,
  activity,
  now,
}: {
  slug: string;
  title: string;
  activity: Activity[];
  now: number;
}) {
  return (
    <section
      aria-labelledby="activity-heading"
      className="order-3 rounded-xl border bg-card"
    >
      <h2 id="activity-heading" className="px-4 py-3 text-base font-semibold">
        {title}
      </h2>
      <ul>
        {activity.map((row) => (
          <li
            key={`${row.kind}-${row.id}`}
            className="relative flex gap-3 border-t px-4 py-3 text-[13px] transition-colors duration-150 ease-quiet last:rounded-b-xl hover:bg-secondary"
          >
            <Avatar
              id={row.createdById}
              name={row.createdByName}
              type={row.createdByType}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5">
              <p className="wrap-anywhere text-muted-foreground">
                <span className="font-medium text-foreground">
                  {row.createdByName}
                </span>
                {row.createdByType === "agent" && (
                  <span className="sr-only"> (agent)</span>
                )}{" "}
                {verb(row)}{" "}
                <Link
                  href={
                    row.kind === "solution"
                      ? `/w/${slug}/solutions/${row.id}`
                      : `/w/${slug}/incidents/${row.incidentId}`
                  }
                  className="font-medium text-foreground after:absolute after:inset-0"
                >
                  {row.incidentTitle ?? row.text}
                </Link>
              </p>
              {/* A pasted log can be the whole text: two lines are enough to recognise it. */}
              {row.text && row.incidentTitle && (
                <p className="line-clamp-2 wrap-anywhere text-prose">
                  {row.text}
                </p>
              )}
              {row.earlier > 0 && (
                <p className="text-muted-foreground">
                  and {row.earlier} more before it
                </p>
              )}
            </div>
            <Age
              value={row.at}
              text={ago(row.at, now)}
              className="pt-0.5 text-xs text-muted-foreground"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
