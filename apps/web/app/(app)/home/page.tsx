import { listMyInvitations, listMyWorkspaces } from "@incidex/core";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { acceptInvitationAction } from "@/actions/invitations";
import { ActionForm } from "@/components/action-form";
import { requireUser } from "@/lib/session";
import { CreateWorkspaceForm } from "./create-workspace-form";

// Where log-in lands. Members go to their workspace; everyone else gets onboarding:
// accept a pending invite, or create a workspace and become its admin.
export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-8 px-4 py-12">
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <Onboarding />
      </Suspense>
    </main>
  );
}

async function Onboarding() {
  const user = await requireUser();
  const [workspace] = await listMyWorkspaces(user);
  if (workspace) redirect(`/w/${workspace.slug}`);

  const invitations = await listMyInvitations(user);

  return (
    <>
      <h1 className="text-2xl font-semibold">Welcome, {user.name}</h1>

      {invitations.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="font-medium">You have been invited</h2>
          <ul className="flex flex-col gap-3">
            {invitations.map((invite) => (
              <li
                key={invite.id}
                className="flex flex-col gap-2 rounded-md border border-zinc-200 p-4 dark:border-zinc-800"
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

      <section className="flex flex-col gap-3">
        <h2 className="font-medium">
          {invitations.length > 0
            ? "Or create your own workspace"
            : "Create your workspace"}
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          You will be its admin and can invite your team.
        </p>
        <CreateWorkspaceForm />
      </section>
    </>
  );
}
