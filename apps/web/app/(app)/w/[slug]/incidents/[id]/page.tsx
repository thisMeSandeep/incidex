import { can, getIncident, listMembers, NotFound } from "@incidex/core";
import { INCIDENT_STATUSES, SEVERITIES } from "@incidex/shared";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { LocalTime } from "@/components/local-time";
import { requireWorkspace } from "@/lib/session";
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
  const commanders = canCommand
    ? (await listMembers(actor)).filter((m) => m.role !== "viewer")
    : [];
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
          <dd>{incident.createdByName}</dd>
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
                ...commanders.map((m) => ({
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
    </main>
  );
}
