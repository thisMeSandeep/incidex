import { can } from "@incidex/core";
import Link from "next/link";
import { Suspense } from "react";
import { FormSkeleton, Skeleton } from "@/components/skeleton";
import { requireWorkspace } from "@/lib/session";
import { AlreadyOpen, AlreadyOpenLine } from "./already-open";
import { CreateIncidentForm } from "./create-incident-form";

export default function NewIncidentPage({
  params,
}: PageProps<"/w/[slug]/incidents/new">) {
  return (
    <Suspense
      fallback={
        <div data-wide>
          <FormSkeleton title="New incident" />
        </div>
      }
    >
      <NewIncident params={params} />
    </Suspense>
  );
}

async function NewIncident({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { actor } = await requireWorkspace(slug);
  if (!can(actor, "incidents.write")) {
    // core refuses the action too; this only saves a viewer from filling in the form.
    return (
      <main className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold">New incident</h1>
        <p className="text-sm text-muted-foreground">
          Your role ({actor.role}) can read incidents but not open them.{" "}
          <Link href={`/w/${slug}/incidents`} className="underline">
            Back to incidents
          </Link>
        </p>
      </main>
    );
  }
  return (
    <main data-wide className="@container flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">New incident</h1>
        <p className="text-sm text-pretty text-muted-foreground">
          A title is enough to start. Add what you know now, and the rest as you
          learn more.
        </p>
        {/* On a narrow page the list would push the form down, so one line stands in for it. */}
        <Suspense>
          <AlreadyOpenLine slug={slug} actor={actor} />
        </Suspense>
      </header>
      <div className="grid gap-3 @3xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] @3xl:items-start">
        <CreateIncidentForm slug={slug} />
        {/* Its own boundary: the form never waits for the list. */}
        <div className="hidden min-w-0 @3xl:block">
          <Suspense fallback={<Skeleton className="h-56 rounded-xl" />}>
            <AlreadyOpen slug={slug} actor={actor} />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
