import { can, listSolutions, ValidationFailed } from "@incidex/core";
import Link from "next/link";
import { Suspense } from "react";
import { buttonClasses } from "@/components/action-form";
import { LocalTime } from "@/components/local-time";
import { requireWorkspace } from "@/lib/session";

export default function SolutionsPage({
  params,
  searchParams,
}: PageProps<"/w/[slug]/solutions">) {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
      <Solutions params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Solutions({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const { cursor } = await searchParams;
  const { actor } = await requireWorkspace(slug);
  const base = `/w/${slug}/solutions`;

  // The cursor comes from the URL, which anyone can edit: a bad one is a message.
  let result: Awaited<ReturnType<typeof listSolutions>> | undefined;
  let error: string | undefined;
  try {
    result = await listSolutions(actor, {
      cursor: Array.isArray(cursor) ? cursor[0] : cursor,
    });
  } catch (e) {
    if (!(e instanceof ValidationFailed)) throw e;
    error = Object.values(e.fieldErrors)[0] ?? e.message;
  }

  return (
    <main className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Solutions</h1>
        {can(actor, "solutions.write") && (
          <Link href={`${base}/new`} className={buttonClasses.primary}>
            Record a solution
          </Link>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}{" "}
          <Link href={base} className="underline">
            First page
          </Link>
        </p>
      ) : result && result.items.length === 0 ? (
        <p className="text-sm text-zinc-500">
          {cursor ? "No more solutions." : "No solutions yet."}
        </p>
      ) : (
        <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {result?.items.map((solution) => (
            <li key={solution.id}>
              <Link
                href={`${base}/${solution.id}`}
                className="flex flex-col gap-1 p-3 hover:bg-zinc-50 dark:hover:bg-zinc-900"
              >
                <span className="font-medium break-words">
                  {solution.title}
                </span>
                <span className="text-sm text-zinc-500">
                  by {solution.createdByName}
                  {solution.createdByType === "agent" && " (agent)"} ·{" "}
                  <LocalTime value={solution.createdAt} />
                  {solution.incidentTitle && ` · ${solution.incidentTitle}`}
                  {solution.tags.length > 0 && ` · ${solution.tags.join(", ")}`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-4 text-sm">
        {cursor && (
          <Link href={base} className="underline">
            First page
          </Link>
        )}
        {result?.nextCursor && (
          <Link
            href={`${base}?cursor=${result.nextCursor}`}
            className="underline"
          >
            Next page
          </Link>
        )}
      </div>
    </main>
  );
}
