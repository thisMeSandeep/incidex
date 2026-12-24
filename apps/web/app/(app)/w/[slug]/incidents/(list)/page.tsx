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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
          <div className="overflow-hidden rounded-xl border bg-card">
            <Table aria-label="Incidents">
              <TableHeader className="hidden @3xl:table-header-group">
                <TableRow>
                  <TableHead>Incident</TableHead>
                  <TableHead>Severity</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Commander</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead>Duration</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((incident) => (
                  <IncidentRow
                    key={incident.id}
                    href={`${base}/${incident.id}`}
                    incident={incident}
                    now={now}
                  />
                ))}
              </TableBody>
            </Table>
          </div>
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

type Incident = Awaited<ReturnType<typeof listIncidents>>["items"][number];

/**
 * One line of six cells. On a narrow page only the title and the start keep their cells, and the
 * other facts are a line under the title.
 */
function IncidentRow({
  href,
  incident,
  now,
}: {
  href: string;
  incident: Incident;
  now: number;
}) {
  const { startedAt, resolvedAt, commanderName, severity, status } = incident;
  const lasted =
    resolvedAt && duration(resolvedAt.getTime() - startedAt.getTime());
  const wide = "hidden @3xl:table-cell";
  return (
    // The link covers the row, so a click anywhere opens it.
    <TableRow className="relative transition-colors duration-150 ease-quiet hover:bg-secondary">
      <TableCell className="w-full whitespace-normal @max-3xl:pr-0">
        <Link
          href={href}
          className="line-clamp-2 font-medium wrap-anywhere after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
        >
          {incident.title}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-muted-foreground @3xl:hidden">
          <SeverityBadge severity={severity} />
          <span className="flex items-center gap-1.5">
            <StatusGlyph status={status} />
            {STATUS_LABELS[status]}
            {lasted && ` in ${lasted}`}
          </span>
          <span className="min-w-0 wrap-anywhere">
            {commanderName ?? "No commander"}
          </span>
        </div>
      </TableCell>
      <TableCell className={wide}>
        <SeverityBadge severity={severity} />
      </TableCell>
      <TableCell className={wide}>
        <span className="flex items-center gap-2">
          <StatusGlyph status={status} />
          {STATUS_LABELS[status]}
        </span>
      </TableCell>
      <TableCell className={wide}>
        <span className="flex items-center gap-2">
          <Avatar name={commanderName} />
          <span
            className={`max-w-40 truncate ${commanderName ? "" : "text-muted-foreground"}`}
          >
            {commanderName ?? "Nobody"}
          </span>
        </span>
      </TableCell>
      <TableCell className="text-[13px] text-muted-foreground @max-3xl:align-top">
        <Age value={startedAt} text={ago(startedAt, now)} />
      </TableCell>
      <TableCell
        className={`text-[13px] text-muted-foreground tabular-nums ${wide}`}
      >
        {lasted ?? "Still open"}
      </TableCell>
    </TableRow>
  );
}
