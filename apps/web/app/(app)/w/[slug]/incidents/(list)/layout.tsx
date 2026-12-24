import { can } from "@incidex/core";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { Skeleton } from "@/components/skeleton";
import { buttonVariants } from "@/components/ui/button";
import { requireWorkspace } from "@/lib/session";
import { Filters } from "./filters";

// The title and filters are here and not in the page: choosing a filter is a navigation, which
// replaces the page. In the layout they keep their focus and what was typed.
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
        <Filters />
      </Suspense>
      {children}
    </main>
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
