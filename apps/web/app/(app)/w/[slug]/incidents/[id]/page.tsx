import {
  can,
  getIncident,
  listActionItems,
  listMembers,
  NotFound,
} from "@incidex/core";
import { INCIDENT_STATUSES, SEVERITIES } from "@incidex/shared";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  deleteActionItemAction,
  setActionItemDoneAction,
} from "@/actions/action-items";
import { ActionForm } from "@/components/action-form";
import { LocalTime } from "@/components/local-time";
import { requireWorkspace } from "@/lib/session";
import { AddActionItemForm, EditActionItemForm } from "./action-item-forms";
import { DetailsForm, FieldSelect } from "./controls";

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
  const { actor } = await requireWorkspace(slug);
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
  const [items, members] = await Promise.all([
    listActionItems(actor, { incidentId: incident.id }),
    canCommand || canEditItems ? listMembers(actor) : Promise.resolve([]),
  ]);
  // Who can be given work: commanders and action-item owners (06-data-model.md §7.2).
  const assignable = members.filter((m) => m.role !== "viewer");
  const ids = { slug, incidentId: incident.id };

  return (
    <main className="flex flex-col gap-6">
      <Link
        href={`/w/${slug}/incidents`}
        className="text-sm text-zinc-500 underline"
      >
        ← Incidents
      </Link>

      <section className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold break-words">{incident.title}</h1>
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
                options={INCIDENT_STATUSES.map((s) => ({ value: s, label: s }))}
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
  );
}
