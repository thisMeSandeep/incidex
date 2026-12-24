import { can, listIncidents, ValidationFailed } from "@incidex/core";
import Link from "next/link";
import { Suspense } from "react";
import { Age } from "@/components/age";
import { Avatar } from "@/components/avatar";
import { EmptyState, IncidentDrawing } from "@/components/empty-state";
import {
  SeverityBadge,
  STATUS_LABELS,
  StatusGlyph,
} from "@/components/incident-look";
import { KeepFresh } from "@/components/keep-fresh";
import { RowsSkeleton } from "@/components/skeleton";
import { buttonVariants } from "@/components/ui/button";
import { ago, duration } from "@/lib/duration";
import { filtersHref, readFilters } from "@/lib/incident-filters";
import { requireWorkspace } from "@/lib/session";

export default function IncidentsPage({
  params,
  searchParams,
}: PageProps<"/w/[slug]/incidents">) {
  return (
    <Suspense fallback={<RowsSkeleton />}>
      <Incidents params={params} searchParams={searchParams} />
    </Suspense>
  );
}

type Query = Record<string, string | string[] | undefined>;

/** The query as the browser wrote it, to build the page links from. */
function toParams(query: Query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const one of [value ?? []].flat()) params.append(key, one);
  }
  return params;
}

async function Incidents({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Query>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const { actor } = await requireWorkspace(slug);
  const base = `/w/${slug}/incidents`;

  // Filters come from the URL, which anyone can edit: a bad value is a message, not a crash.
  let result: Awaited<ReturnType<typeof listIncidents>>;
  try {
    result = await listIncidents(actor, {
      status: query.status,
      severity: query.severity,
      // The form sets one; a hand-made URL may repeat it.
      q: [query.q].flat()[0],
      cursor: query.cursor,
    });
  } catch (error) {
    if (!(error instanceof ValidationFailed)) throw error;
    return (
      <p role="alert" className="text-sm text-destructive-foreground">
        {Object.values(error.fieldErrors)[0] ?? error.message}{" "}
        <Link href={base} className="underline">
          Start over
        </Link>
      </p>
    );
  }

  const now = Date.now();
  const { items, nextCursor } = result;
  const here = filtersHref(base, readFilters(toParams(query)));
  const filtered = here !== base;
  if (items.length === 0 && !filtered && !query.cursor) {
    return (
      <EmptyState
        drawing={<IncidentDrawing />}
        title="No incidents yet"
        action={
          can(actor, "incidents.write") && (
            <Link href={`${base}/new`} className={buttonVariants()}>
              Open the first one
            </Link>
          )
        }
      >
        Every incident stays here with its timeline, so the next one like it is
        solved faster.
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <KeepFresh />
      {items.length === 0 ? (
        <p role="status" className="text-sm text-muted-foreground">
          {filtered
            ? "No incidents match these filters."
            : "No more incidents."}
        </p>
      ) : (
        <>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border bg-card">
            {items.map((incident) => (
              <li
                key={incident.id}
                className="relative flex items-start gap-3 px-4 py-3 transition-colors duration-150 ease-quiet hover:bg-secondary sm:items-center"
              >
                <span className="mt-1 sm:mt-0">
                  <StatusGlyph status={incident.status} />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Link
                    href={`${base}/${incident.id}`}
                    className="line-clamp-2 text-sm font-medium wrap-anywhere after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
                  >
                    {incident.title}
                  </Link>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
                    <SeverityBadge severity={incident.severity} />
                    {STATUS_LABELS[incident.status]}
                    {incident.resolvedAt && (
                      <span>
                        in{" "}
                        {duration(
                          incident.resolvedAt.getTime() -
                            incident.startedAt.getTime(),
                        )}
                      </span>
                    )}
                  </div>
                </div>
                <span className="sr-only">
                  {incident.commanderName
                    ? `Commander ${incident.commanderName}`
                    : "No commander"}
                </span>
                <span
                  title={incident.commanderName ?? "No commander"}
                  className="relative hidden sm:block"
                >
                  <Avatar name={incident.commanderName} />
                </span>
                <Age
                  value={incident.startedAt}
                  text={ago(incident.startedAt, now)}
                  className="mt-0.5 text-right text-xs text-muted-foreground sm:mt-0 sm:w-20"
                />
              </li>
            ))}
          </ul>
          {/* Heard after a filter changes what is listed. */}
          <p role="status" className="sr-only">
            {items.length} {items.length === 1 ? "incident" : "incidents"} on
            this page
          </p>
        </>
      )}
      {(query.cursor || nextCursor) && (
        <nav aria-label="Pages" className="flex gap-2">
          {query.cursor && (
            <Link
              href={here}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              First page
            </Link>
          )}
          {nextCursor && (
            <Link
              href={`${here}${filtered ? "&" : "?"}cursor=${encodeURIComponent(nextCursor)}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Next page
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
