import { can, listIncidents, ValidationFailed } from "@incidex/core";
import { INCIDENT_STATUSES, SEVERITIES } from "@incidex/shared";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { LocalTime } from "@/components/local-time";
import { ListSkeleton } from "@/components/skeleton";
import { Button, buttonVariants } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import { requireWorkspace } from "@/lib/session";

export default function IncidentsPage({
  params,
  searchParams,
}: PageProps<"/w/[slug]/incidents">) {
  return (
    <Suspense fallback={<ListSkeleton title="Incidents" search />}>
      <Incidents params={params} searchParams={searchParams} />
    </Suspense>
  );
}

type Query = Record<string, string | string[] | undefined>;

/** The first value of a query parameter (the form sets one; a hand-made URL may repeat it). */
const first = (v: string | string[] | undefined) =>
  Array.isArray(v) ? v[0] : v;

/** The list URL with the current filters, and optionally a page cursor. */
function listHref(base: string, query: Query, cursor?: string) {
  const params = new URLSearchParams();
  for (const key of ["status", "severity", "q"] as const) {
    for (const value of [query[key]].flat()) {
      if (value) params.append(key, value);
    }
  }
  if (cursor) params.set("cursor", cursor);
  const search = params.toString();
  return search ? `${base}?${search}` : base;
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
  const filtered = Boolean(
    first(query.status) || first(query.severity) || first(query.q),
  );

  // Filters come from the URL, which anyone can edit: a bad value is a message, not a crash.
  let result: Awaited<ReturnType<typeof listIncidents>> | undefined;
  let error: string | undefined;
  try {
    result = await listIncidents(actor, {
      status: query.status,
      severity: query.severity,
      q: query.q,
      cursor: query.cursor,
    });
  } catch (e) {
    if (!(e instanceof ValidationFailed)) throw e;
    error = Object.values(e.fieldErrors)[0] ?? e.message;
  }

  const nextHref = result?.nextCursor
    ? listHref(base, query, result.nextCursor)
    : undefined;

  return (
    <main className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Incidents</h1>
        {can(actor, "incidents.write") && (
          <Link href={`${base}/new`} className={buttonVariants()}>
            New incident
          </Link>
        )}
      </div>

      {/* A GET form: filters go into the URL, so they survive a refresh and can be shared. */}
      <Form action={base} className="flex flex-wrap items-center gap-2">
        <input
          name="q"
          type="search"
          placeholder="Search title and description"
          defaultValue={first(query.q)}
          aria-label="Search"
          className={`${fieldClass} min-w-56 flex-1`}
        />
        <select
          name="status"
          defaultValue={first(query.status) ?? ""}
          aria-label="Status"
          className={fieldClass}
        >
          <option value="">Any status</option>
          {INCIDENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          name="severity"
          defaultValue={first(query.severity) ?? ""}
          aria-label="Severity"
          className={fieldClass}
        >
          <option value="">Any severity</option>
          {SEVERITIES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <Button type="submit" variant="outline">
          Apply
        </Button>
        {filtered && (
          <Link href={base} className="text-sm underline">
            Clear
          </Link>
        )}
      </Form>

      {error ? (
        <p role="alert" className="text-sm text-destructive-foreground">
          {error}{" "}
          <Link href={base} className="underline">
            Start over
          </Link>
        </p>
      ) : result && result.items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {filtered || query.cursor
            ? "No incidents match these filters."
            : "No incidents yet."}
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border bg-card">
          {result?.items.map((incident) => (
            <li key={incident.id}>
              <Link
                href={`${base}/${incident.id}`}
                className="flex flex-col gap-1 p-3 hover:bg-background"
              >
                <span className="font-medium break-words">
                  {incident.title}
                </span>
                <span className="text-sm text-muted-foreground">
                  {incident.severity} · {incident.status} · started{" "}
                  <LocalTime value={incident.startedAt} />
                  {incident.commanderName &&
                    ` · commander ${incident.commanderName}`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-4 text-sm">
        {query.cursor && (
          <Link href={listHref(base, query)} className="underline">
            First page
          </Link>
        )}
        {nextHref && (
          <Link href={nextHref} className="underline">
            Next page
          </Link>
        )}
      </div>
    </main>
  );
}
