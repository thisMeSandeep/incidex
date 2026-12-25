import { can, listMembers } from "@incidex/core";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Skeleton } from "@/components/skeleton";
import { buttonVariants } from "@/components/ui/button";
import { requireWorkspace } from "@/lib/session";
import { Filters } from "./filters";

// The title and filters are here and not in the page, so they do not wait for the rows.
export default function IncidentListLayout({
  children,
  params,
}: LayoutProps<"/w/[slug]/incidents">) {
  return (
    <main data-wide className="@container flex flex-col gap-5">
      <header className="flex min-h-9 items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Incidents</h1>
        <Suspense>
          <NewIncident params={params} />
        </Suspense>
      </header>
      <Suspense fallback={<Skeleton className="h-28 w-full" />}>
        <ListFilters params={params} />
      </Suspense>
      {children}
    </main>
  );
}

async function ListFilters({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { actor } = await requireWorkspace(slug);
  const members = await listMembers(actor);
  return (
    <Filters
      // Viewers cannot command. Only what is shown: these props are sent to the browser.
      people={members
        .filter((member) => member.role !== "viewer")
        .map(({ userId, name }) => ({ userId, name }))}
    />
  );
}

async function NewIncident({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { actor } = await requireWorkspace(slug);
  if (!can(actor, "incidents.write")) return null;
  return (
    <Link href={`/w/${slug}/incidents/new`} className={buttonVariants()}>
      <PlusIcon aria-hidden="true" />
      New incident
    </Link>
  );
}
