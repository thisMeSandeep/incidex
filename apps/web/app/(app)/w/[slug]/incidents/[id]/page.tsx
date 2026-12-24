import {
  can,
  getIncident,
  incidentSuggestions,
  listActionItems,
  listFindings,
  listIncidentSolutions,
  listMembers,
  listTimelineEvents,
  NotFound,
  postmortemState,
  timelineExtractionAvailable,
} from "@incidex/core";
import { documentName, SEVERITIES, statusChoices } from "@incidex/shared";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  deleteActionItemAction,
  setActionItemDoneAction,
} from "@/actions/action-items";
import { deleteFindingAction } from "@/actions/findings";
import { ActionForm } from "@/components/action-form";
import { LocalTime } from "@/components/local-time";
import { QueryProvider } from "@/components/query-provider";
import { DetailSkeleton } from "@/components/skeleton";
import { Writers } from "@/components/writers";
import { realtimeUrl } from "@/lib/realtime-url";
import { requireWorkspace } from "@/lib/session";
import { AddActionItemForm, EditActionItemForm } from "./action-item-forms";
import { DetailsForm, FieldSelect } from "./controls";
import { AddFindingForm, EditFindingForm } from "./finding-forms";
import { LiveConnection } from "./live-connection";
import { LiveSolutions, type SolutionRow } from "./live-solutions";
import { LiveTimeline, type TimelineRow } from "./live-timeline";
import { NotesEditor } from "./notes-editor";
import { PresenceList } from "./presence-list";
import { SimilarIncidents, type SuggestionsWire } from "./similar-incidents";

export default function IncidentPage({
  params,
}: PageProps<"/w/[slug]/incidents/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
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
  const canEditTimeline = can(actor, "timelineEvents.write");
  const canEditFindings = can(actor, "findings.write");
  const canRecordSolutions = can(actor, "solutions.write");
  const [items, events, findings, solutions, suggestions, postmortem, members] =
    await Promise.all([
      listActionItems(actor, { incidentId: incident.id }),
      listTimelineEvents(actor, { incidentId: incident.id }),
      listFindings(actor, { incidentId: incident.id }),
      listIncidentSolutions(actor, { incidentId: incident.id }),
      incidentSuggestions(actor, { incidentId: incident.id }),
      postmortemState(actor, { incidentId: incident.id }),
      canCommand || canEditItems ? listMembers(actor) : Promise.resolve([]),
    ]);
  // Who can be given work: commanders and action-item owners (06-data-model.md §7.2).
  const assignable = members.filter((m) => m.role !== "viewer");
  const ids = { slug, incidentId: incident.id };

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
        <main className="flex flex-col gap-6">
          <Link
            href={`/w/${slug}/incidents`}
            className="text-sm text-muted-foreground underline"
          >
            ← Incidents
          </Link>

          <section className="flex flex-col gap-2">
            <h1 className="text-2xl font-semibold break-words">
              {incident.title}
            </h1>
            <PresenceList myUserId={user.id} />
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted-foreground">Started</dt>
              <dd>
                <LocalTime value={incident.startedAt} />
              </dd>
              {incident.resolvedAt && (
                <>
                  <dt className="text-muted-foreground">Resolved</dt>
                  <dd>
                    <LocalTime value={incident.resolvedAt} />
                  </dd>
                </>
              )}
              <dt className="text-muted-foreground">Opened by</dt>
              <dd>
                {incident.createdByName}
                {incident.createdByType === "agent" && (
                  <span className="text-muted-foreground"> (agent)</span>
                )}
              </dd>
              {!canWrite && (
                <>
                  <dt className="text-muted-foreground">Severity</dt>
                  <dd>{incident.severity}</dd>
                  <dt className="text-muted-foreground">Status</dt>
                  <dd>{incident.status}</dd>
                </>
              )}
              {!canCommand && (
                <>
                  <dt className="text-muted-foreground">Commander</dt>
                  <dd>{incident.commanderName ?? "Nobody yet"}</dd>
                </>
              )}
            </dl>
          </section>

          {(canWrite || canCommand) && (
            <section className="flex flex-wrap gap-4">
              {canWrite && (
                <>
                  <FieldSelect
                    key={`status-${incident.status}`}
                    {...ids}
                    name="status"
                    label="Status"
                    value={incident.status}
                    // Only the moves allowed from the current status; core checks again.
                    options={statusChoices(incident.status).map((s) => ({
                      value: s,
                      label:
                        incident.status === "resolved" && s === "investigating"
                          ? "investigating (reopen)"
                          : s,
                    }))}
                  />
                  <FieldSelect
                    key={`severity-${incident.severity}`}
                    {...ids}
                    name="severity"
                    label="Severity"
                    value={incident.severity}
                    options={SEVERITIES.map((s) => ({ value: s, label: s }))}
                  />
                </>
              )}
              {canCommand && (
                <FieldSelect
                  key={`commander-${incident.commanderId ?? ""}`}
                  {...ids}
                  name="commanderId"
                  label="Commander"
                  value={incident.commanderId ?? ""}
                  options={[
                    { value: "", label: "Nobody" },
                    ...assignable.map((m) => ({
                      value: m.userId,
                      label: m.userId === actor.id ? `${m.name} (me)` : m.name,
                    })),
                  ]}
                />
              )}
            </section>
          )}

          {canWrite ? (
            <DetailsForm
              {...ids}
              title={incident.title}
              description={incident.description}
            />
          ) : (
            <section className="flex flex-col gap-1">
              <h2 className="text-sm font-medium text-muted-foreground">
                Description
              </h2>
              <p className="whitespace-pre-wrap break-words">
                {incident.description || "No description."}
              </p>
            </section>
          )}

          <section className="flex flex-col gap-1">
            <h2 className="font-medium">Postmortem</h2>
            {postmortem === "unavailable" ? (
              <p className="text-sm text-muted-foreground">
                Available once the incident is resolved.
              </p>
            ) : (
              <p className="text-sm">
                <Link
                  href={`/w/${slug}/incidents/${incident.id}/postmortem`}
                  className="underline"
                >
                  Open the postmortem
                </Link>
                {postmortem === "locked" && (
                  <span className="text-muted-foreground">
                    {" "}
                    (read only until the incident is resolved again)
                  </span>
                )}
              </p>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="font-medium">Similar incidents</h2>
            {/* Live (5.5): they appear once the incident is embedded, without a refresh. */}
            <SimilarIncidents
              slug={slug}
              incidentId={incident.id}
              initial={
                JSON.parse(JSON.stringify(suggestions)) as SuggestionsWire
              }
              canMark={canRecordSolutions}
            />
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="font-medium">Notes</h2>
            <NotesEditor user={{ id: user.id, name: user.name }} />
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="font-medium">Timeline</h2>
            {/* Live (4.5): rows written elsewhere appear here. Adds go through an outbox (4.7). */}
            <LiveTimeline
              slug={slug}
              incidentId={incident.id}
              initial={toWire<TimelineRow>(events)}
              canEdit={canEditTimeline}
              canExtract={timelineExtractionAvailable()}
            />
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="font-medium">Findings</h2>
            {findings.length === 0 ? (
              <p className="text-sm text-muted-foreground">No findings yet.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border bg-card">
                {findings.map((finding) => (
                  <li
                    key={finding.id}
                    className="flex flex-col gap-1 p-3 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-medium">
                        {finding.kind === "root_cause"
                          ? "Root cause"
                          : "Hypothesis"}
                      </span>
                      <span className="text-muted-foreground">
                        {finding.confidence} confidence
                      </span>
                      <Writers row={finding} />
                      {canEditFindings && (
                        <ActionForm
                          action={deleteFindingAction}
                          hidden={{ slug, findingId: finding.id }}
                          label="Delete"
                          variant="danger"
                          confirm={{
                            title: "Delete this finding?",
                            description: "This cannot be undone.",
                          }}
                          className="ml-auto flex flex-col gap-2"
                        />
                      )}
                    </div>
                    <p className="whitespace-pre-wrap break-words">
                      {finding.statement}
                    </p>
                    {finding.evidence && (
                      <pre className="max-h-48 overflow-auto rounded bg-secondary p-2 text-xs whitespace-pre-wrap break-words">
                        {finding.evidence}
                      </pre>
                    )}
                    {canEditFindings && (
                      <details>
                        <summary className="cursor-pointer text-muted-foreground">
                          Edit
                        </summary>
                        <EditFindingForm
                          key={finding.updatedAt.toISOString()}
                          slug={slug}
                          finding={finding}
                        />
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canEditFindings && (
              <AddFindingForm slug={slug} incidentId={incident.id} />
            )}
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="font-medium">Solutions</h2>
            {/* Live (5.1): a solution an agent records shows up without a refresh. */}
            <LiveSolutions
              slug={slug}
              incidentId={incident.id}
              initial={toWire<SolutionRow>(solutions)}
              canRecord={canRecordSolutions}
            />
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="font-medium">Action items</h2>
            {items.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No action items yet.
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border bg-card">
                {items.map((item) => (
                  <li key={item.id} className="flex flex-col gap-1 p-3 text-sm">
                    <div className="flex flex-wrap items-center gap-3">
                      <span
                        className={`min-w-48 flex-1 break-words ${item.doneAt ? "text-muted-foreground line-through" : ""}`}
                      >
                        {item.title}
                      </span>
                      <span className="text-muted-foreground">
                        {item.ownerName ?? "No owner"}
                        {item.dueDate && ` · due ${item.dueDate}`}
                      </span>
                      {canEditItems && (
                        <>
                          {/* Sends done=true or done=false, never "toggle": a double click is harmless. */}
                          <ActionForm
                            action={setActionItemDoneAction}
                            hidden={{
                              slug,
                              actionItemId: item.id,
                              done: item.doneAt ? "false" : "true",
                            }}
                            label={item.doneAt ? "Reopen" : "Done"}
                            variant="secondary"
                          />
                          <ActionForm
                            action={deleteActionItemAction}
                            hidden={{ slug, actionItemId: item.id }}
                            label="Delete"
                            variant="danger"
                            confirm={{
                              title: `Delete "${item.title}"?`,
                              description: "This cannot be undone.",
                            }}
                          />
                        </>
                      )}
                    </div>
                    {canEditItems && (
                      <details>
                        <summary className="cursor-pointer text-muted-foreground">
                          Edit
                        </summary>
                        {/* Remounts when the item changes, so the form shows the saved values. */}
                        <EditActionItemForm
                          key={item.updatedAt.toISOString()}
                          slug={slug}
                          item={item}
                          owners={assignable}
                        />
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canEditItems && (
              <AddActionItemForm
                slug={slug}
                incidentId={incident.id}
                owners={assignable}
              />
            )}
          </section>
        </main>
      </LiveConnection>
    </QueryProvider>
  );
}

/** Rows as the browser holds them: dates as ISO strings, like the live messages (step 4.5). */
function toWire<T>(rows: unknown[]): T[] {
  return JSON.parse(JSON.stringify(rows));
}
