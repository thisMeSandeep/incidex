import Link from "next/link";
import { Suspense } from "react";
import { requireWorkspace } from "@/lib/session";

export default function WorkspacePage({ params }: PageProps<"/w/[slug]">) {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
      <Overview params={params} />
    </Suspense>
  );
}

async function Overview({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { workspace, actor } = await requireWorkspace(slug);
  return (
    <main className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">{workspace.name}</h1>
      {workspace.description && (
        <p className="text-zinc-600 dark:text-zinc-400">
          {workspace.description}
        </p>
      )}
      <p className="text-sm text-zinc-500">
        Your role: {actor.role}.{" "}
        <Link href={`/w/${slug}/incidents`} className="underline">
          Go to incidents
        </Link>
      </p>
    </main>
  );
}
