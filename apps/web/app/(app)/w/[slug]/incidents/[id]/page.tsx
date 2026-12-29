import {
  can,
  getIncident,
  incidentSuggestions,
  listActionItems,
  listFindings,
  listIncidentSolutions,
  listMembers,
  listPendingApprovals,
  listTimelineEvents,
  NotFound,
  postmortemState,
  timelineExtractionAvailable,
} from "@incidex/core";
import { documentName } from "@incidex/shared";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/components/card";
import { QueryProvider } from "@/components/query-provider";
import { IncidentSkeleton } from "@/components/skeleton";
import { realtimeUrl } from "@/lib/realtime-url";
import { requireWorkspace } from "@/lib/session";
import type { ApprovalRow } from "../../approval-request";
import { Fixes } from "./fixes";
import { IncidentHeader } from "./header";
import { IncidentBar } from "./incident-bar";
import { type ActionItemRow, LiveActionItems } from "./live-action-items";
import { LiveApprovals } from "./live-approvals";
import { LiveConnection } from "./live-connection";
import { type FindingRow, LiveFindings } from "./live-findings";
import { type IncidentRow, LiveIncident } from "./live-incident";
import type { SolutionRow } from "./live-solutions";
import { LiveTimeline, type TimelineRow } from "./live-timeline";
import { NotesEditor } from "./notes-editor";
import { Panel, PanelsProvider } from "./panels";
import type { SuggestionsWire } from "./similar-incidents";

export default function IncidentPage({
  params,
}: PageProps<"/w/[slug]/incidents/[id]">) {
  return (
    <Suspense fallback={<IncidentSkeleton />}>
      <Incident params={params} />
    </Suspense>
  );
}

async function Incident({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  const { actor, user, workspace } = await requireWorkspace(slug);
  // Another workspace's incident, an unknown id or a mangled URL: the same 404.
  const incident = await getIncident(actor, { incidentId: id }).catch(
    (error) => {
      if (error instanceof NotFound) notFound();
      throw error;
    },
  );

  // The UI hides controls a role cannot use; core refuses them anyway.
  const canWrite = can(actor, "incidents.write");
  const canCommand = can(actor, "incidents.command");
  const canEditItems = can(actor, "actionItems.write");
  const [
    approvals,
    items,
    events,
    findings,
    solutions,
    suggestions,
    postmortem,
    members,
  ] = await Promise.all([
    listPendingApprovals(actor, { incidentId: incident.id }),
    listActionItems(actor, { incidentId: incident.id }),
    listTimelineEvents(actor, { incidentId: incident.id }),
    listFindings(actor, { incidentId: incident.id }),
    listIncidentSolutions(actor, { incidentId: incident.id }),
    incidentSuggestions(actor, { incidentId: incident.id }),
    postmortemState(actor, { incidentId: incident.id }),
    canCommand || canEditItems ? listMembers(actor) : Promise.resolve([]),
  ]);
  // Who can be given work: commanders and action-item owners (06-data-model.md §7.2).
  const people = members
    .filter((member) => member.role !== "viewer")
    .map(({ userId, name }) => ({ userId, name }));
  const ids = { slug, incidentId: incident.id };
  const now = Date.now();
  const canRecordSolutions = can(actor, "solutions.write");

  return (
    // One realtime connection for the page: the notes, who is here and live rows (4.3 to 4.5).
    <QueryProvider>
      <LiveConnection
        url={realtimeUrl()}
        name={documentName({
          workspaceId: workspace.id,
          incidentId: incident.id,
          kind: "notes",
        })}
        slug={slug}
        incidentId={incident.id}
        kind="notes"
        // A first guess; the realtime server decides (step 4.2).
        readOnly={!canWrite}
      >
        <LiveIncident slug={slug} initial={toWire<IncidentRow>(incident)}>
          <PanelsProvider>
            <main data-wide className="@container flex flex-col">
              <IncidentHeader
                canWrite={canWrite}
                canDelete={can(actor, "incidents.delete")}
                postmortem={postmortem}
                now={now}
              />
              <LiveApprovals
                {...ids}
                initial={toWire<ApprovalRow[]>(approvals)}
                canDecide={canWrite}
              />
              <div className="h-4" />
              <IncidentBar
                myUserId={user.id}
                canWrite={canWrite}
                canCommand={canCommand}
                people={people}
              />
              <div className="mt-4">
                <Panel tab="timeline">
                  <LiveTimeline
                    {...ids}
                    initial={toWire<TimelineRow[]>(events)}
                    canEdit={can(actor, "timelineEvents.write")}
                    canExtract={timelineExtractionAvailable()}
                    now={now}
                  />
                </Panel>
                <Panel tab="findings">
                  <LiveFindings
                    {...ids}
                    initial={toWire<FindingRow[]>(findings)}
                    canEdit={can(actor, "findings.write")}
                  />
                </Panel>
                <Panel tab="notes">
                  <Card title="Notes">
                    <div className="px-4 pb-4">
                      <NotesEditor user={{ id: user.id, name: user.name }} />
                    </div>
                  </Card>
                </Panel>
                <Panel tab="actions">
                  <LiveActionItems
                    {...ids}
                    initial={toWire<ActionItemRow[]>(items)}
                    canEdit={canEditItems}
                    owners={people}
                    myUserId={user.id}
                  />
                </Panel>
                <Panel tab="fixes">
                  <Fixes
                    {...ids}
                    suggestions={toWire<SuggestionsWire>(suggestions)}
                    solutions={toWire<SolutionRow[]>(solutions)}
                    canRecord={canRecordSolutions}
                    now={now}
                  />
                </Panel>
              </div>
            </main>
          </PanelsProvider>
        </LiveIncident>
      </LiveConnection>
    </QueryProvider>
  );
}

/** As the browser holds it: dates as ISO strings, like the live messages (step 4.5). */
function toWire<T>(rows: unknown): T {
  return JSON.parse(JSON.stringify(rows));
}
