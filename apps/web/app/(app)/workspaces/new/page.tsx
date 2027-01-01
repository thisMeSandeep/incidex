import { listMyInvitations, listMyWorkspaces } from "@incidex/core";
import { ArrowLeftIcon } from "lucide-react";
import { cookies } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { AuthFrame, AuthHeading, AuthSkeleton } from "@/components/auth-frame";
import { LAST_WORKSPACE, workspaceToOpen } from "@/lib/last-workspace";
import { requireUser } from "@/lib/session";
import { JoinOrCreate } from "../../join-or-create";

// Another workspace, for someone who may already have one (/home sends them on to it).
export default function NewWorkspacePage() {
  return (
    <AuthFrame>
      <Suspense fallback={<AuthSkeleton rows={4} />}>
        <NewWorkspace />
      </Suspense>
    </AuthFrame>
  );
}

async function NewWorkspace() {
  const user = await requireUser();
  const last = (await cookies()).get(LAST_WORKSPACE)?.value;
  const [workspaces, invitations] = await Promise.all([
    listMyWorkspaces(user),
    listMyInvitations(user),
  ]);
  const back = workspaceToOpen(workspaces, last);

  return (
    <>
      {back && (
        <Link
          href={`/w/${back.slug}`}
          className="flex w-fit max-w-full items-center gap-1.5 text-sm text-muted-foreground transition-colors duration-150 ease-quiet hover:text-foreground"
        >
          <ArrowLeftIcon aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate">Back to {back.name}</span>
        </Link>
      )}
      <AuthHeading
        title={invitations.length > 0 ? "Add a workspace" : "New workspace"}
      >
        It has its own incidents, members and agents. You can switch between
        your workspaces at any time.
      </AuthHeading>
      <JoinOrCreate
        user={user}
        invitations={invitations}
        workspaces={workspaces.length}
      />
    </>
  );
}
