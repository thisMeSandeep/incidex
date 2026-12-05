// Step 4.1's test page: an incident's shared notes in a plain textarea. Step 4.3 replaces it
// with the Tiptap editor on the incident page itself.
import { can, getIncident, NotFound } from "@incidex/core";
import { documentName } from "@incidex/shared";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { realtimeUrl } from "@/lib/realtime-url";
import { requireWorkspace } from "@/lib/session";
import { NotesTextarea } from "./notes-textarea";

export default function NotesPage({
  params,
}: PageProps<"/w/[slug]/incidents/[id]/notes">) {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
      <Notes params={params} />
    </Suspense>
  );
}

async function Notes({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  const { actor, workspace } = await requireWorkspace(slug);
  // The same 404 as the incident page for another workspace's incident or a mangled URL.
  const incident = await getIncident(actor, { incidentId: id }).catch(
    (error) => {
      if (error instanceof NotFound) notFound();
      throw error;
    },
  );
  // A first guess for the textarea; the realtime server decides (step 4.2).
  const readOnly = !can(actor, "incidents.write");

  return (
    <main className="flex flex-col gap-4">
      <Link
        href={`/w/${slug}/incidents/${incident.id}`}
        className="text-sm text-zinc-500 underline"
      >
        ← {incident.title}
      </Link>
      <h1 className="text-2xl font-semibold">Shared notes (test page)</h1>
      <NotesTextarea
        url={realtimeUrl()}
        name={documentName({
          workspaceId: workspace.id,
          incidentId: incident.id,
          kind: "notes",
        })}
        slug={slug}
        incidentId={incident.id}
        readOnly={readOnly}
      />
    </main>
  );
}
