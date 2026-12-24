import { listMyInvitations, listMyWorkspaces } from "@incidex/core";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { acceptInvitationAction } from "@/actions/invitations";
import { ActionForm } from "@/components/action-form";
import { AuthFrame, AuthHeading, AuthSkeleton } from "@/components/auth-frame";
import { SignOutButton } from "@/components/sign-out-button";
import { requireUser } from "@/lib/session";
import { CreateWorkspaceForm } from "./create-workspace-form";

// Where log-in lands. Members go to their workspace; everyone else gets onboarding:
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
  const [workspace] = await listMyWorkspaces(user);
  if (workspace) redirect(`/w/${workspace.slug}`);

  const invitations = await listMyInvitations(user);

  return (
    <>
      <AuthHeading title={`Welcome, ${user.name}`}>
        {invitations.length > 0
          ? "Join the team that invited you, or start a workspace of your own."
          : "Create a workspace for your team. You will be its admin and can invite people next."}
      </AuthHeading>

      {invitations.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">You have been invited</h2>
          <ul className="flex flex-col gap-3">
            {invitations.map((invite) => (
              <li
                key={invite.id}
                className="flex flex-col gap-2 rounded-lg border p-4"
              >
                <p className="text-sm">
                  {invite.invitedBy} invited you to{" "}
                  <strong>{invite.workspaceName}</strong> as {invite.role}.
                </p>
                <ActionForm
                  action={acceptInvitationAction}
                  hidden={{ invitationId: invite.id }}
                  label="Accept and join"
                  pendingLabel="Joining…"
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section
        className={`flex flex-col gap-3 ${invitations.length > 0 ? "border-t pt-6" : ""}`}
      >
        {invitations.length > 0 && (
          <h2 className="text-sm font-medium">Or create your own workspace</h2>
        )}
        <CreateWorkspaceForm second={invitations.length > 0} />
      </section>

      {/* Invites are matched by address: signed in with another one, this is the way out. */}
      <div className="flex items-center justify-between gap-3 border-t pt-6 text-sm text-muted-foreground">
        <span className="flex min-w-0 flex-col">
          Signed in as
          <span className="truncate text-foreground" title={user.email}>
            {user.email}
          </span>
        </span>
        <SignOutButton />
      </div>
    </>
  );
}
