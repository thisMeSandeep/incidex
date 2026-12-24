import Link from "next/link";
import { Suspense } from "react";
import { DetailSkeleton } from "@/components/skeleton";
import { requireWorkspace } from "@/lib/session";

export default function WorkspacePage({ params }: PageProps<"/w/[slug]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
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
        <p className="text-muted-foreground">{workspace.description}</p>
      )}
      <p className="text-sm text-muted-foreground">
        Your role: {actor.role}.{" "}
        <Link href={`/w/${slug}/incidents`} className="underline">
          Go to incidents
        </Link>
      </p>
    </main>
  );
}
