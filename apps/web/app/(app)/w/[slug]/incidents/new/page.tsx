import { can } from "@incidex/core";
import Link from "next/link";
import { Suspense } from "react";
import { FormSkeleton } from "@/components/skeleton";
import { requireWorkspace } from "@/lib/session";
import { CreateIncidentForm } from "./create-incident-form";

export default function NewIncidentPage({
  params,
}: PageProps<"/w/[slug]/incidents/new">) {
  return (
    <Suspense fallback={<FormSkeleton title="New incident" />}>
      <NewIncident params={params} />
    </Suspense>
  );
}

async function NewIncident({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { actor } = await requireWorkspace(slug);
  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">New incident</h1>
      {can(actor, "incidents.write") ? (
        <CreateIncidentForm slug={slug} />
      ) : (
        // core refuses the action too; this only saves a viewer from filling in the form.
        <p className="text-sm text-muted-foreground">
          Your role ({actor.role}) can read incidents but not open them.{" "}
          <Link href={`/w/${slug}/incidents`} className="underline">
            Back to incidents
          </Link>
        </p>
      )}
    </main>
  );
}
