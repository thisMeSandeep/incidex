import { can, getSolution, NotFound } from "@incidex/core";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { QueryProvider } from "@/components/query-provider";
import { DetailSkeleton } from "@/components/skeleton";
import { requireWorkspace } from "@/lib/session";
import { SolutionView, type SolutionWire } from "./solution-view";

export default function SolutionPage({
  params,
}: PageProps<"/w/[slug]/solutions/[id]">) {
  return (
    <Suspense
      fallback={
        <div data-wide>
          <DetailSkeleton />
        </div>
      }
    >
      <Solution params={params} />
    </Suspense>
  );
}

async function Solution({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  const { actor } = await requireWorkspace(slug);
  // Another workspace's solution, an unknown id or a mangled URL: the same 404.
  const solution = await getSolution(actor, { solutionId: id }).catch(
    (error) => {
      if (error instanceof NotFound) notFound();
      throw error;
    },
  );
  // Dates as text, as the page's own GET brings them.
  const initial: SolutionWire = JSON.parse(JSON.stringify(solution));
  return (
    <QueryProvider>
      <SolutionView
        slug={slug}
        initial={initial}
        canEdit={can(actor, "solutions.write")}
      />
    </QueryProvider>
  );
}
