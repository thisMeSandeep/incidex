import {
  can,
  getIncident,
  listActionItems,
  listFindings,
  listMembers,
  listTimelineEvents,
  NotFound,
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
import { deleteTimelineEventAction } from "@/actions/timeline-events";
import { ActionForm } from "@/components/action-form";
import { LocalTime } from "@/components/local-time";
import { realtimeUrl } from "@/lib/realtime-url";
import { requireWorkspace } from "@/lib/session";
import { AddActionItemForm, EditActionItemForm } from "./action-item-forms";
import { DetailsForm, FieldSelect } from "./controls";
import { AddFindingForm, EditFindingForm } from "./finding-forms";
import { LiveConnection } from "./live-connection";
import { NotesEditor } from "./notes-editor";
import { PresenceList } from "./presence-list";
import { AddTimelineEventForm, EditTimelineEventForm } from "./timeline-forms";

export default function IncidentPage({
  params,
}: PageProps<"/w/[slug]/incidents/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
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
  const [items, events, findings, members] = await Promise.all([
    listActionItems(actor, { incidentId: incident.id }),
    listTimelineEvents(actor, { incidentId: incident.id }),
    listFindings(actor, { incidentId: incident.id }),
    canCommand || canEditItems ? listMembers(actor) : Promise.resolve([]),
  ]);
  // Who can be given work: commanders and action-item owners (06-data-model.md §7.2).
  const assignable = members.filter((m) => m.role !== "viewer");
  const ids = { slug, incidentId: incident.id };

  return (
    // One realtime connection for the page: the notes and who is here (steps 4.3, 4.4).
    <LiveConnection
      url={realtimeUrl()}
      name={documentName({
        workspaceId: workspace.id,
        incidentId: incident.id,
        kind: "notes",
      })}
      slug={slug}
      incidentId={incident.id}
      // A first guess; the realtime server decides (step 4.2).
      readOnly={!canWrite}
    >
      <main className="flex flex-col gap-6">
        <Link
          href={`/w/${slug}/incidents`}
          className="text-sm text-zinc-500 underline"
        >
          ← Incidents
        </Link>

        <section className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold break-words">
            {incident.title}
          </h1>
          <PresenceList myUserId={user.id} />
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-zinc-500">Started</dt>
            <dd>
              <LocalTime value={incident.startedAt} />
            </dd>
            {incident.resolvedAt && (
              <>
                <dt className="text-zinc-500">Resolved</dt>
                <dd>
                  <LocalTime value={incident.resolvedAt} />
                </dd>
              </>
            )}
            <dt className="text-zinc-500">Opened by</dt>
            <dd>
              {incident.createdByName}
              {incident.createdByType === "agent" && (
                <span className="text-zinc-500"> (agent)</span>
              )}
            </dd>
            {!canWrite && (
              <>
                <dt className="text-zinc-500">Severity</dt>
                <dd>{incident.severity}</dd>
                <dt className="text-zinc-500">Status</dt>
                <dd>{incident.status}</dd>
              </>
            )}
            {!canCommand && (
              <>
                <dt className="text-zinc-500">Commander</dt>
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
            <h2 className="text-sm font-medium text-zinc-500">Description</h2>
            <p className="whitespace-pre-wrap break-words">
              {incident.description || "No description."}
            </p>
          </section>
        )}

        <section className="flex flex-col gap-3">
          <h2 className="font-medium">Notes</h2>
          <NotesEditor user={{ id: user.id, name: user.name }} />
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-medium">Timeline</h2>
          {events.length === 0 ? (
            <p className="text-sm text-zinc-500">No events yet.</p>
          ) : (
            <ol className="divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {events.map((event) => (
                <li key={event.id} className="flex flex-col gap-1 p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium">
                      <LocalTime value={event.occurredAt} />
                    </span>
                    <span className="rounded bg-zinc-100 px-1.5 text-xs dark:bg-zinc-800">
                      {event.eventType}
                    </span>
                    <Writers row={event} />
                    {canEditTimeline && (
                      <ActionForm
                        action={deleteTimelineEventAction}
                        hidden={{ slug, timelineEventId: event.id }}
                        label="Delete"
                        variant="danger"
                        confirm="Delete this event? This cannot be undone."
                        className="ml-auto flex flex-col gap-2"
                      />
                    )}
                  </div>
                  {/* Plain text: whatever a person or agent wrote is shown, never run as HTML. */}
                  <p className="whitespace-pre-wrap break-words">
                    {event.body}
                  </p>
                  {canEditTimeline && (
                    <details>
                      <summary className="cursor-pointer text-zinc-500">
                        Edit
                      </summary>
                      <EditTimelineEventForm
                        key={event.updatedAt.toISOString()}
                        slug={slug}
                        event={event}
                      />
                    </details>
                  )}
                </li>
              ))}
            </ol>
          )}
          {canEditTimeline && (
            <AddTimelineEventForm slug={slug} incidentId={incident.id} />
          )}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="font-medium">Findings</h2>
          {findings.length === 0 ? (
            <p className="text-sm text-zinc-500">No findings yet.</p>
          ) : (
            <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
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
                    <span className="text-zinc-500">
                      {finding.confidence} confidence
                    </span>
                    <Writers row={finding} />
                    {canEditFindings && (
                      <ActionForm
                        action={deleteFindingAction}
                        hidden={{ slug, findingId: finding.id }}
                        label="Delete"
                        variant="danger"
                        confirm="Delete this finding? This cannot be undone."
                        className="ml-auto flex flex-col gap-2"
                      />
                    )}
                  </div>
                  <p className="whitespace-pre-wrap break-words">
                    {finding.statement}
                  </p>
                  {finding.evidence && (
                    <pre className="max-h-48 overflow-auto rounded bg-zinc-50 p-2 text-xs whitespace-pre-wrap break-words dark:bg-zinc-900">
                      {finding.evidence}
                    </pre>
                  )}
                  {canEditFindings && (
                    <details>
                      <summary className="cursor-pointer text-zinc-500">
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
          <h2 className="font-medium">Action items</h2>
          {items.length === 0 ? (
            <p className="text-sm text-zinc-500">No action items yet.</p>
          ) : (
            <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {items.map((item) => (
                <li key={item.id} className="flex flex-col gap-1 p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      className={`min-w-48 flex-1 break-words ${item.doneAt ? "text-zinc-400 line-through" : ""}`}
                    >
                      {item.title}
                    </span>
                    <span className="text-zinc-500">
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
                          confirm={`Delete "${item.title}"?`}
                        />
                      </>
                    )}
                  </div>
                  {canEditItems && (
                    <details>
                      <summary className="cursor-pointer text-zinc-500">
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
  );
}

/** "by Claude Code (agent) · edited by Ana": who wrote a row and who changed it last. */
function Writers({
  row,
}: {
  row: {
    createdByName: string;
    createdByType: "human" | "agent";
    updatedByName: string | null;
    updatedByType: "human" | "agent" | null;
  };
}) {
  const agent = <span className="text-zinc-400"> (agent)</span>;
  return (
    <span className="text-zinc-500">
      by {row.createdByName}
      {row.createdByType === "agent" && agent}
      {row.updatedByName && (
        <>
          {" "}
          · edited by {row.updatedByName}
          {row.updatedByType === "agent" && agent}
        </>
      )}
    </span>
  );
}
