import type { overview } from "@incidex/core";
import Link from "next/link";
import { Age } from "@/components/age";
import { SeverityBadge, StatusGlyph } from "@/components/incident-look";
import { ago, duration } from "@/lib/duration";

export function RecentlyResolved({
  slug,
  incidents,
  now,
}: {
  slug: string;
  incidents: Awaited<ReturnType<typeof overview>>["resolved"];
  now: number;
}) {
  const base = `/w/${slug}/incidents`;
  return (
    <section
      aria-labelledby="resolved-heading"
      className="order-4 rounded-xl border bg-card"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
        <h2 id="resolved-heading" className="text-base font-semibold">
          Recently resolved
        </h2>
        <Link
          href={`${base}?status=resolved`}
          className="text-[13px] text-muted-foreground transition-colors duration-150 ease-quiet hover:text-foreground"
        >
          All resolved
        </Link>
      </div>
      <ul>
        {incidents.map(({ id, title, severity, startedAt, resolvedAt }) => (
          <li
            key={id}
            className="relative flex items-start gap-3 border-t px-4 py-3 transition-colors duration-150 ease-quiet last:rounded-b-xl hover:bg-secondary"
          >
            <span className="mt-1">
              <StatusGlyph status="resolved" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <Link
                href={`${base}/${id}`}
                className="line-clamp-2 text-sm font-medium wrap-anywhere after:absolute after:inset-0"
              >
                {title}
              </Link>
              {resolvedAt && (
                <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                  <SeverityBadge severity={severity} />
                  Took {duration(resolvedAt.getTime() - startedAt.getTime())}
                </p>
              )}
            </div>
            {resolvedAt && (
              <Age
                value={resolvedAt}
                text={ago(resolvedAt, now)}
                className="mt-0.5 text-xs text-muted-foreground"
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
