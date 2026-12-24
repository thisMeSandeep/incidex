import { can } from "@incidex/core";
import Link from "next/link";
import { Suspense } from "react";
import { requireWorkspace } from "@/lib/session";

// Not async: params is awaited inside the boundary, so the frame renders without waiting.
export default function WorkspaceLayout({
  children,
  params,
}: LayoutProps<"/w/[slug]">) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8">
      <Suspense fallback={<nav className="h-6" />}>
        <WorkspaceNav params={params} />
      </Suspense>
      {children}
    </div>
  );
}

async function WorkspaceNav({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { workspace, actor } = await requireWorkspace(slug);
  return (
    <nav className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <span className="font-semibold">{workspace.name}</span>
      <Link href={`/w/${slug}`} className="hover:underline">
        Overview
      </Link>
      <Link href={`/w/${slug}/incidents`} className="hover:underline">
        Incidents
      </Link>
      <Link href={`/w/${slug}/solutions`} className="hover:underline">
        Solutions
      </Link>
      <Link href={`/w/${slug}/members`} className="hover:underline">
        Members
      </Link>
      {can(actor, "agents.manage") && (
        <Link href={`/w/${slug}/agents`} className="hover:underline">
          Agents
        </Link>
      )}
    </nav>
  );
}
