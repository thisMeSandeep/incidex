import {
  can,
  getIncident,
  listPostmortemSuggestions,
  listTimelineEvents,
  NotFound,
  postmortemDraftAvailable,
  postmortemState,
  publishedPostmortem,
} from "@incidex/core";
import { documentName } from "@incidex/shared";
import Link from "next/link";
import { notFound } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { EmptyState, PostmortemDrawing } from "@/components/empty-state";
import { SeverityBadge, StatusGlyph } from "@/components/incident-look";
import { LocalTime } from "@/components/local-time";
import { QueryProvider } from "@/components/query-provider";
import { PostmortemSkeleton } from "@/components/skeleton";
import { buttonVariants } from "@/components/ui/button";
import { duration } from "@/lib/duration";
import { STATUS_CONFIG } from "@/lib/incident-config";
import { realtimeUrl } from "@/lib/realtime-url";
import { requireWorkspace } from "@/lib/session";
import { LiveConnection } from "../live-connection";
import type { TimelineRow } from "../live-timeline";
import { ExportButton } from "./export-button";
import { PostmortemEditor } from "./postmortem-editor";
import { PublishButton, PublishedNote } from "./publish";
import type { SuggestionRow } from "./suggestions";

// The incident's postmortem (step 6.3), on its own page: a second shared document, so this page
// has its own realtime connection and the incident page keeps its one.
export default function PostmortemPage({
  params,
}: PageProps<"/w/[slug]/incidents/[id]/postmortem">) {
  return (
    <Suspense fallback={<PostmortemSkeleton />}>
      <Postmortem params={params} />
    </Suspense>
  );
}

async function Postmortem({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  const { actor, user, workspace } = await requireWorkspace(slug);
  const ids = { incidentId: id };
  // Another workspace's incident, an unknown id or a mangled URL: the same 404.
  const [incident, postmortem, events, suggestions, published] =
    await Promise.all([
      getIncident(actor, ids),
      postmortemState(actor, ids),
      listTimelineEvents(actor, ids),
      listPostmortemSuggestions(actor, ids),
      publishedPostmortem(actor, ids),
    ]).catch((error) => {
      if (error instanceof NotFound) notFound();
      throw error;
    });
  const canWrite = can(actor, "incidents.write");

  const back = `/w/${slug}/incidents/${incident.id}`;
  const { label } = STATUS_CONFIG[incident.status];

  const took =
    incident.resolvedAt &&
    duration(incident.resolvedAt.getTime() - incident.startedAt.getTime());

  const heading = (actions?: ReactNode, note?: ReactNode) => (
    <header className="flex flex-col items-start gap-2 pb-4">
      <Link
        href={back}
        className="mb-2 max-w-full truncate text-sm text-muted-foreground transition-colors duration-150 ease-quiet hover:text-foreground"
      >
        ← {incident.title}
      </Link>
      <div className="flex w-full flex-wrap items-center justify-between gap-3">
        <h1 className="text-[22px] leading-tight font-medium tracking-tight @xl:text-[28px]">
          Postmortem
        </h1>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
        <SeverityBadge severity={incident.severity} />
        <span className="flex items-center gap-1.5 font-medium text-foreground">
          <StatusGlyph status={incident.status} />
          {label}
        </span>
        {incident.resolvedAt && (
          <span>
            <LocalTime value={incident.resolvedAt} />, after {took}
          </span>
        )}
      </p>
      {note}
    </header>
  );

  if (postmortem === "unavailable") {
    return (
      <main data-wide className="@container flex flex-col">
        {heading()}
        <EmptyState
          drawing={<PostmortemDrawing />}
          title="Opens when the incident is resolved"
          action={
            <Link
              href={back}
              className={buttonVariants({ variant: "outline" })}
            >
              Go to the incident
            </Link>
          }
        >
          A postmortem says how the incident ended, and this one is still going
          on.
          {canWrite && " Change its status on the incident page."}
        </EmptyState>
      </main>
    );
  }

  return (
    <QueryProvider>
      <LiveConnection
        url={realtimeUrl()}
        name={documentName({
          workspaceId: workspace.id,
          incidentId: incident.id,
          kind: "postmortem",
        })}
        slug={slug}
        incidentId={incident.id}
        kind="postmortem"
        // A first guess; the realtime server decides (step 4.2).
        readOnly={!canWrite || postmortem === "locked"}
      >
        <main data-wide className="@container flex flex-col">
          {heading(
            <>
              <ExportButton
                facts={{
                  title: incident.title,
                  severity: incident.severity,
                  status: label,
                  startedAt: incident.startedAt,
                  resolvedAt: incident.resolvedAt,
                  duration: took,
                }}
              />
              {canWrite && (
                <PublishButton
                  slug={slug}
                  incidentId={incident.id}
                  published={published}
                />
              )}
            </>,
            published && (
              <PublishedNote
                slug={slug}
                incidentId={incident.id}
                published={published}
                reopened={incident.status !== "resolved"}
              />
            ),
          )}
          <PostmortemEditor
            slug={slug}
            incidentId={incident.id}
            user={{ id: user.id, name: user.name }}
            canWrite={canWrite}
            draftAvailable={postmortemDraftAvailable()}
            initialEvents={JSON.parse(JSON.stringify(events)) as TimelineRow[]}
            initialSuggestions={
              JSON.parse(JSON.stringify(suggestions)) as SuggestionRow[]
            }
          />
        </main>
      </LiveConnection>
    </QueryProvider>
  );
}
