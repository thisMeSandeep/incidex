import { listMyInvitations, listMyWorkspaces } from "@incidex/core";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthFrame, AuthHeading, AuthSkeleton } from "@/components/auth-frame";
import { LAST_WORKSPACE, workspaceToOpen } from "@/lib/last-workspace";
import { requireUser } from "@/lib/session";
import { JoinOrCreate } from "../join-or-create";

// Where log-in lands. Members go to the workspace they used last; everyone else gets onboarding:
// accept a pending invite, or create a workspace and become its admin.
export default function HomePage() {
  return (
    <AuthFrame>
      <Suspense fallback={<AuthSkeleton rows={4} />}>
        <Onboarding />
      </Suspense>
    </AuthFrame>
  );
}

async function Onboarding() {
  const user = await requireUser();
  const last = (await cookies()).get(LAST_WORKSPACE)?.value;
  const workspace = workspaceToOpen(await listMyWorkspaces(user), last);
  if (workspace) redirect(`/w/${workspace.slug}`);

  const invitations = await listMyInvitations(user);

  return (
    <>
      <AuthHeading title={`Welcome, ${user.name}`}>
        {invitations.length > 0
          ? "Join the team that invited you, or start a workspace of your own."
          : "Create a workspace for your team. You will be its admin and can invite people next."}
      </AuthHeading>
      <JoinOrCreate user={user} invitations={invitations} workspaces={0} />
    </>
  );
}
