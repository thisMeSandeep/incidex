import { can, listMembers, listPendingInvitations } from "@incidex/core";
import { Suspense } from "react";
import {
  resendInvitationAction,
  revokeInvitationAction,
} from "@/actions/invitations";
import { leaveWorkspaceAction, removeMemberAction } from "@/actions/members";
import { ActionForm } from "@/components/action-form";
import { requireWorkspace } from "@/lib/session";
import { InviteForm, RoleSelect } from "./client-forms";

export default function MembersPage({
  params,
}: PageProps<"/w/[slug]/members">) {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
      <Members params={params} />
    </Suspense>
  );
}

async function Members({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { actor } = await requireWorkspace(slug);
  // The UI hides admin controls from others; core enforces the same rule on every action.
  const isAdmin = can(actor, "members.manage");
  const [members, pending] = await Promise.all([
    listMembers(actor),
    isAdmin ? listPendingInvitations(actor) : Promise.resolve([]),
  ]);

  return (
    <main className="flex flex-col gap-8">
      <section className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold">Members</h1>
        <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {members.map((member) => {
            const isMe = member.userId === actor.id;
            return (
              <li
                key={member.userId}
                className="flex flex-wrap items-center gap-3 p-3"
              >
                <div className="flex min-w-48 flex-1 flex-col">
                  <span className="font-medium">
                    {member.name}
                    {isMe && <span className="text-zinc-500"> (you)</span>}
                  </span>
                  <span className="text-sm text-zinc-500">{member.email}</span>
                </div>
                {isAdmin ? (
                  <RoleSelect
                    slug={slug}
                    userId={member.userId}
                    role={member.role}
                  />
                ) : (
                  <span className="text-sm">{member.role}</span>
                )}
                {isAdmin && !isMe && (
                  <ActionForm
                    action={removeMemberAction}
                    hidden={{ slug, userId: member.userId }}
                    label="Remove"
                    variant="danger"
                    confirm={`Remove ${member.name} from this workspace?`}
                  />
                )}
                {isMe && (
                  <ActionForm
                    action={leaveWorkspaceAction}
                    hidden={{ slug }}
                    label="Leave"
                    variant="secondary"
                    confirm="Leave this workspace?"
                  />
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {isAdmin && (
        <section className="flex flex-col gap-3">
          <h2 className="font-medium">Invite people</h2>
          <InviteForm slug={slug} />
          {pending.length > 0 && (
            <>
              <h3 className="text-sm font-medium text-zinc-600 dark:text-zinc-400">
                Open invites
              </h3>
              <ul className="divide-y divide-zinc-200 rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                {pending.map((invite) => (
                  <li
                    key={invite.id}
                    className="flex flex-wrap items-center gap-3 p-3 text-sm"
                  >
                    <span className="min-w-48 flex-1">
                      {invite.email} · {invite.role}
                      {invite.expired && (
                        <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                          Expired
                        </span>
                      )}
                      <span className="block text-zinc-500">
                        Invited by {invite.invitedBy},{" "}
                        {invite.expired ? "expired" : "expires"}{" "}
                        {invite.expiresAt.toISOString().slice(0, 10)}
                      </span>
                    </span>
                    {/* A new link and a fresh 7 days: for "I never got it" and expired invites. */}
                    <ActionForm
                      action={resendInvitationAction}
                      hidden={{ slug, invitationId: invite.id }}
                      label="Resend"
                      pendingLabel="Sending…"
                      variant="secondary"
                    />
                    <ActionForm
                      action={revokeInvitationAction}
                      hidden={{ slug, invitationId: invite.id }}
                      label="Revoke"
                      variant="secondary"
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </main>
  );
}
