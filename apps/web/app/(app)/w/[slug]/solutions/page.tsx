import { can, listSolutionsPage, listSolutionTags } from "@incidex/core";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, SolutionDrawing } from "@/components/empty-state";
import { QueryProvider } from "@/components/query-provider";
import { RowsSkeleton, Skeleton } from "@/components/skeleton";
import { buttonVariants } from "@/components/ui/button";
import { readPage } from "@/lib/incident-filters";
import { requireWorkspace } from "@/lib/session";
import {
  readSolutionFilters,
  solutionListInput,
  solutionsHref,
} from "@/lib/solution-filters";
import { SolutionList, type SolutionsWire } from "./solution-list";

export default function SolutionsPage({
  params,
  searchParams,
}: PageProps<"/w/[slug]/solutions">) {
  return (
    <main data-wide className="@container flex flex-col gap-5">
      <header className="flex min-h-9 items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Solutions</h1>
        <Suspense>
          <RecordLink params={params} />
        </Suspense>
      </header>
      <Suspense
        fallback={
          <>
            <Skeleton className="h-19 w-full" />
            <RowsSkeleton />
          </>
        }
      >
        <Solutions params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function RecordLink({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { actor } = await requireWorkspace(slug);
  if (!can(actor, "solutions.write")) return null;
  return (
    <Link href={`/w/${slug}/solutions/new`} className={buttonVariants()}>
      <PlusIcon aria-hidden="true" />
      Record a solution
    </Link>
  );
}

/** The first rows, from the server. After that the list fetches its own (solution-list.tsx). */
async function Solutions({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const inUrl = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const one of [value ?? []].flat()) inUrl.append(key, one);
  }
  const { actor } = await requireWorkspace(slug);
  const [result, tags] = await Promise.all([
    listSolutionsPage(actor, solutionListInput(inUrl)),
    listSolutionTags(actor),
  ]);
  const filters = readSolutionFilters(inUrl);
  if (
    result.total === 0 &&
    !filters.q &&
    filters.tags.length === 0 &&
    filters.writers.length === 0
  ) {
    return (
      <EmptyState drawing={<SolutionDrawing />} title="No solutions yet">
        Write down what fixed an incident, and it is suggested when something
        similar happens. Agents record theirs here too.
      </EmptyState>
    );
  }
  const initial: SolutionsWire = JSON.parse(
    JSON.stringify({ ...result, at: Date.now() }),
  );
  return (
    <QueryProvider>
      <SolutionList
        slug={slug}
        tags={tags}
        initial={initial}
        initialKey={solutionsHref("", filters, readPage(inUrl))}
      />
    </QueryProvider>
  );
}
