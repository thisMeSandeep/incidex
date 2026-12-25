import { can } from "@incidex/core";
import Link from "next/link";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/skeleton";
import { linkedIncident } from "@/lib/incident-choices";
import { requireWorkspace } from "@/lib/session";
import { RecordSolution } from "../solution-form";

export default function NewSolutionPage({
  params,
  searchParams,
}: PageProps<"/w/[slug]/solutions/new">) {
  return (
    <Suspense fallback={<FormSkeleton title="Record a solution" />}>
      <NewSolution params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function NewSolution({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const { actor } = await requireWorkspace(slug);

  if (!can(actor, "solutions.write")) {
    // core refuses the action too; this only saves a viewer from filling in the form.
    return (
      <main className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold">Record a solution</h1>
        <p className="text-sm text-muted-foreground">
          Your role ({actor.role}) can read solutions but not record them.{" "}
          <Link href={`/w/${slug}/solutions`} className="underline">
            Back to solutions
          </Link>
        </p>
      </main>
    );
  }

  // "Record a solution" on an incident page links here with ?incident=<id>.
  const wanted = Array.isArray(query.incident)
    ? query.incident[0]
    : query.incident;
  const { linked, missing } = await linkedIncident(actor, wanted);

  return (
    <main className="@container flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Record a solution</h1>
        <p className="text-sm text-pretty text-muted-foreground">
          What fixed it, for whoever meets this next. It is suggested on similar
          incidents, to people and agents.
        </p>
      </header>
      {missing && (
        <p
          role="alert"
          className="rounded-md bg-warning-tint px-3 py-2 text-sm text-warning-foreground"
        >
          The incident in this link cannot be found (it may have been deleted).
          Choose another below, or record the solution without one.
        </p>
      )}
      <RecordSolution slug={slug} incident={linked} />
    </main>
  );
}
