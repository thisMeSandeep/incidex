import { can, listIncidentsPage } from "@incidex/core";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, IncidentDrawing } from "@/components/empty-state";
import { QueryProvider } from "@/components/query-provider";
import { RowsSkeleton } from "@/components/skeleton";
import { buttonVariants } from "@/components/ui/button";
import {
  filtersHref,
  listInput,
  readFilters,
  readPage,
} from "@/lib/incident-filters";
import { requireWorkspace } from "@/lib/session";
import { IncidentList, type IncidentsWire } from "./incident-list";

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

/** The query as the browser wrote it. */
function toParams(query: Query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const one of [value ?? []].flat()) params.append(key, one);
  }
  return params;
}

/** The first rows, from the server. After that the list fetches its own (incident-list.tsx). */
async function Incidents({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Query>;
}) {
  const { slug } = await params;
  // Anyone can edit a URL: what it asks for that does not exist is left out, never an error.
  const inUrl = toParams(await searchParams);
  const { actor } = await requireWorkspace(slug);
  const result = await listIncidentsPage(actor, listInput(inUrl));
  const { statuses, severities, q, commander } = readFilters(inUrl);
  const filtered =
    statuses.length > 0 || severities.length > 0 || q || commander;

  if (result.total === 0 && !filtered) {
    return (
      <EmptyState
        drawing={<IncidentDrawing />}
        title="No incidents yet"
        action={
          can(actor, "incidents.write") && (
            <Link
              href={`/w/${slug}/incidents/new`}
              className={buttonVariants()}
            >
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
  const initial: IncidentsWire = JSON.parse(
    JSON.stringify({ ...result, at: Date.now() }),
  );
  return (
    <QueryProvider>
      <IncidentList
        slug={slug}
        initial={initial}
        initialKey={filtersHref("", readFilters(inUrl), readPage(inUrl))}
      />
    </QueryProvider>
  );
}
