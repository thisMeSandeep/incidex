import { can, overview } from "@incidex/core";
import { PlusIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { EmptyState, IncidentDrawing } from "@/components/empty-state";
import { KeepFresh } from "@/components/keep-fresh";
import { OverviewSkeleton } from "@/components/skeleton";
import { buttonVariants } from "@/components/ui/button";
import { filtersHref } from "@/lib/incident-filters";
import { requireWorkspace } from "@/lib/session";
import { RecentActivity } from "./activity";
import { AllClear, LeadIncident } from "./lead";
import { RecentlyResolved } from "./resolved";
import { WaitingForYou } from "./waiting";

export default function OverviewPage({ params }: PageProps<"/w/[slug]">) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Overview params={params} />
    </Suspense>
  );
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

async function Overview({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { workspace, actor } = await requireWorkspace(slug);
  const { open, lead, resolved, waiting, activity } = await overview(actor);
  // One moment for every "2h ago" on the page.
  const now = Date.now();
  const last = resolved[0];
  const canOpen = can(actor, "incidents.write");
  // Viewers are given nothing to do: an always empty list would only puzzle them.
  const canWait = can(actor, "actionItems.write");
  const newIncident = (
    <Link href={`/w/${slug}/incidents/new`} className={buttonVariants()}>
      <PlusIcon aria-hidden="true" />
      New incident
    </Link>
  );
  const beside = canWait || resolved.length > 0;

  return (
    <main data-wide className="@container flex flex-col gap-7">
      <KeepFresh />
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-2xl font-semibold">Overview</h1>
          <p className="text-sm text-muted-foreground">
            {open === 0 ? (
              "No open incidents"
            ) : (
              // Only one of them is on this page: this is the way to the others.
              <Link
                href={filtersHref(`/w/${slug}/incidents`, {
                  statuses: ["investigating", "identified", "mitigated"],
                  severities: [],
                  q: "",
                })}
                className="underline decoration-input underline-offset-2 transition-colors duration-150 ease-quiet hover:text-foreground"
              >
                {plural(open, "open incident", "open incidents")}
              </Link>
            )}
            {waiting.total > 0 &&
              `, ${plural(waiting.total, "thing", "things")} waiting for you`}
          </p>
          {workspace.description && (
            <p className="line-clamp-2 max-w-prose text-sm wrap-anywhere text-muted-foreground">
              {workspace.description}
            </p>
          )}
        </div>
        {canOpen && (lead || last) && newIncident}
      </header>

      {/* Two stacks side by side, each as tall as its own cards. In one column the stacks dissolve
          (contents), and the order classes put what waits for you right after the lead. */}
      <div
        className={`flex flex-col gap-3 ${beside ? "@3xl:grid @3xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] @3xl:items-start" : ""}`}
      >
        <div className="contents @3xl:flex @3xl:min-w-0 @3xl:flex-col @3xl:gap-3">
          {lead ? (
            <LeadIncident
              slug={slug}
              lead={lead}
              canCommand={can(actor, "incidents.command")}
              now={now}
            />
          ) : last ? (
            <AllClear
              slug={slug}
              last={last}
              toReview={waiting.suggestions.some(
                (s) => s.incidentId === last.id,
              )}
              now={now}
            />
          ) : (
            <EmptyState
              drawing={<IncidentDrawing />}
              title="No incidents yet"
              action={canOpen && newIncident}
            >
              When something breaks, open an incident. People and agents then
              work on it in one place, and the fix is kept.
            </EmptyState>
          )}
          {activity.length > 0 && (
            <RecentActivity
              slug={slug}
              title={lead ? "Activity on other incidents" : "Recent activity"}
              activity={activity}
              now={now}
            />
          )}
        </div>
        {beside && (
          <div className="contents @3xl:flex @3xl:min-w-0 @3xl:flex-col @3xl:gap-3">
            {canWait && (
              <WaitingForYou slug={slug} waiting={waiting} now={now} />
            )}
            {resolved.length > 0 && (
              <RecentlyResolved slug={slug} incidents={resolved} now={now} />
            )}
          </div>
        )}
      </div>
    </main>
  );
}
