import type { listMyInvitations, SessionUser } from "@incidex/core";
import { acceptInvitationAction } from "@/actions/invitations";
import { ActionForm } from "@/components/action-form";
import { SignOutButton } from "@/components/sign-out-button";
import { CreateWorkspaceForm } from "./create-workspace-form";

/** The ways into a workspace: accept an open invite, or create one and become its admin. */
export function JoinOrCreate({
  user,
  invitations,
  workspaces,
}: {
  user: SessionUser;
  invitations: Awaited<ReturnType<typeof listMyInvitations>>;
  /** How many this person is in. */
  workspaces: number;
}) {
  return (
    <>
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
        {/* Next.js keeps a page you left, with what was typed. After one is created, the next
            starts empty. */}
        <CreateWorkspaceForm key={workspaces} second={invitations.length > 0} />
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
