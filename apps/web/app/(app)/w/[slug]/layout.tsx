import { can, countOpenIncidents, listMyWorkspaces } from "@incidex/core";
import { Suspense } from "react";
import { SidebarSkeleton } from "@/components/skeleton";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { requireWorkspace } from "@/lib/session";

// Not async: params is awaited inside the boundary, so the frame renders without waiting. Every
// page also checks the session and the workspace itself (see lib/session.ts for why).
export default function WorkspaceLayout({
  children,
  params,
}: LayoutProps<"/w/[slug]">) {
  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <Suspense fallback={<SidebarSkeleton />}>
        <Sidebar params={params} />
      </Suspense>
      {/* The target of the skip link, so it can take the focus; it is not a control. */}
      <div
        id="content"
        tabIndex={-1}
        className="min-w-0 flex-1 scroll-mt-14 outline-hidden"
      >
        {/* A reading column; a page that needs the room (the overview) puts data-wide on its root. */}
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 has-data-wide:max-w-326 md:px-8 md:py-10">
          {children}
        </div>
      </div>
    </div>
  );
}

async function Sidebar({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { user, workspace, actor } = await requireWorkspace(slug);
  const [workspaces, count] = await Promise.all([
    listMyWorkspaces(user),
    countOpenIncidents(actor),
  ]);
  // Only what is shown: these props are sent to the browser.
  return (
    <WorkspaceSidebar
      current={{ slug: workspace.slug, name: workspace.name }}
      workspaces={workspaces.map((w) => ({ slug: w.slug, name: w.name }))}
      user={{ id: user.id, name: user.name, email: user.email }}
      role={actor.role}
      showAgents={can(actor, "agents.manage")}
      openIncidents={{ count, at: Date.now() }}
    />
  );
}
