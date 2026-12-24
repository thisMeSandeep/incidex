import {
  can,
  listSolutions,
  type Match,
  type MeaningStatus,
  type Solution,
  searchSolutions,
  ValidationFailed,
} from "@incidex/core";
import { SOLUTION_SEARCH_LIMIT_MAX } from "@incidex/shared";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { LocalTime } from "@/components/local-time";
import { ListSkeleton } from "@/components/skeleton";
import { Button, buttonVariants } from "@/components/ui/button";
import { fieldClass } from "@/components/ui/input";
import { requireWorkspace } from "@/lib/session";

export default function SolutionsPage({
  params,
  searchParams,
}: PageProps<"/w/[slug]/solutions">) {
  return (
    <Suspense fallback={<ListSkeleton title="Solutions" search />}>
      <Solutions params={params} searchParams={searchParams} />
    </Suspense>
  );
}

/** The first value of a query parameter (the form sets one; a hand-made URL may repeat it). */
const first = (v: string | string[] | undefined) =>
  Array.isArray(v) ? v[0] : v;

async function Solutions({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const { actor } = await requireWorkspace(slug);
  const base = `/w/${slug}/solutions`;
  const q = first(query.q)?.trim() || undefined;
  const cursor = first(query.cursor);

  // With words: the best keyword matches (step 5.2), no pages. Without: newest first, paged.
  // Both come from the URL, which anyone can edit: a bad value is a message, not a crash.
  let items: (Solution & { match?: Match })[] = [];
  let byMeaning: MeaningStatus | undefined;
  let nextCursor: string | undefined;
  let error: string | undefined;
  try {
    if (q) {
      ({ items, byMeaning } = await searchSolutions(actor, {
        q,
        limit: SOLUTION_SEARCH_LIMIT_MAX,
      }));
    } else {
      ({ items, nextCursor } = await listSolutions(actor, { cursor }));
    }
  } catch (e) {
    if (!(e instanceof ValidationFailed)) throw e;
    error = Object.values(e.fieldErrors)[0] ?? e.message;
  }

  return (
    <main className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Solutions</h1>
        {can(actor, "solutions.write") && (
          <Link href={`${base}/new`} className={buttonVariants()}>
            Record a solution
          </Link>
        )}
      </div>

      {/* A GET form: the search goes into the URL, so it survives a refresh and can be shared. */}
      <Form action={base} className="flex flex-wrap items-center gap-2">
        <input
          name="q"
          type="search"
          placeholder='The error or the problem, like ECONNREFUSED or "database ran out of connections"'
          defaultValue={q}
          aria-label="Search solutions"
          className={`${fieldClass} min-w-64 flex-1`}
        />
        <Button type="submit" variant="outline">
          Search
        </Button>
        {q && (
          <Link href={base} className="text-sm underline">
            Clear
          </Link>
        )}
      </Form>

      {q && byMeaning && byMeaning !== "used" && (
        <p className="text-sm text-warning-foreground">
          {byMeaning === "off"
            ? "Search by meaning is not set up (no OpenRouter key): matching words only, and every word must appear."
            : "Search by meaning is unavailable right now: matching words only, and every word must appear."}
        </p>
      )}

      {error ? (
        <p role="alert" className="text-sm text-destructive-foreground">
          {error}{" "}
          <Link href={base} className="underline">
            All solutions
          </Link>
        </p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {q
            ? "No solution matches these words or their meaning. Try other words."
            : cursor
              ? "No more solutions."
              : "No solutions yet."}
        </p>
      ) : (
        <>
          {q && (
            <p className="text-sm text-muted-foreground">
              {items.length === SOLUTION_SEARCH_LIMIT_MAX
                ? `The best ${items.length} matches. Add a word to narrow them down.`
                : `${items.length} ${items.length === 1 ? "match" : "matches"}, best first.`}
            </p>
          )}
          <ul className="divide-y divide-border rounded-lg border bg-card">
            {items.map((solution) => (
              <li key={solution.id}>
                <Link
                  href={`${base}/${solution.id}`}
                  className="flex flex-col gap-1 p-3 hover:bg-background"
                >
                  <span className="font-medium break-words">
                    {solution.title}
                  </span>
                  {solution.match && (
                    <span className="text-xs text-muted-foreground">
                      {solution.match.by === "keywords"
                        ? "Matches your words"
                        : `${solution.match.by === "both" ? "Matches your words and meaning" : "Similar in meaning"} (${Math.round((solution.match.similarity ?? 0) * 100)}%)`}
                    </span>
                  )}
                  {q && (
                    // What was done, so a result can be judged without opening it.
                    <span className="line-clamp-2 text-sm break-words">
                      <span className="text-muted-foreground">Fix: </span>
                      {solution.fix}
                    </span>
                  )}
                  <span className="text-sm text-muted-foreground">
                    by {solution.createdByName}
                    {solution.createdByType === "agent" && " (agent)"} ·{" "}
                    <LocalTime value={solution.createdAt} />
                    {solution.incidentTitle && ` · ${solution.incidentTitle}`}
                    {solution.tags.length > 0 &&
                      ` · ${solution.tags.join(", ")}`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {!q && (
        <div className="flex gap-4 text-sm">
          {cursor && (
            <Link href={base} className="underline">
              First page
            </Link>
          )}
          {nextCursor && (
            <Link href={`${base}?cursor=${nextCursor}`} className="underline">
              Next page
            </Link>
          )}
        </div>
      )}
    </main>
  );
}
