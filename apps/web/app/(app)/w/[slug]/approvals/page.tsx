import { can, listApprovals } from "@incidex/core";
import { Suspense } from "react";
import { QueryProvider } from "@/components/query-provider";
import { ListSkeleton } from "@/components/skeleton";
import { requireWorkspace } from "@/lib/session";
import { ApprovalList, type Approvals } from "./approval-list";

export default function ApprovalsPage({
  params,
}: PageProps<"/w/[slug]/approvals">) {
  return (
    <Suspense fallback={<ListSkeleton title="Approvals" />}>
      <ApprovalsOf params={params} />
    </Suspense>
  );
}

async function ApprovalsOf({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { actor } = await requireWorkspace(slug);
  const approvals = await listApprovals(actor);
  return (
    <main className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Approvals</h1>
        <p className="text-sm text-pretty text-muted-foreground">
          Agents can’t resolve or reopen an incident themselves. They ask here,
          and a person decides.
        </p>
      </header>
      <QueryProvider>
        <ApprovalList
          slug={slug}
          // As the browser gets it later: dates as ISO strings.
          initial={JSON.parse(JSON.stringify(approvals)) as Approvals}
          canDecide={can(actor, "incidents.write")}
        />
      </QueryProvider>
    </main>
  );
}
