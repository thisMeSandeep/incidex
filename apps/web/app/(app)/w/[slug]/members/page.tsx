import { can, listMembers, listPendingInvitations } from "@incidex/core";
import { MEMBER_ROLES } from "@incidex/shared";
import { MailIcon } from "lucide-react";
import { Suspense } from "react";
import {
  resendInvitationAction,
  revokeInvitationAction,
} from "@/actions/invitations";
import { ActionForm } from "@/components/action-form";
import { Card } from "@/components/card";
import { ListSkeleton } from "@/components/skeleton";
import { Badge } from "@/components/ui/badge";
import { ROLE_CONFIG } from "@/lib/roles";
import { requireWorkspace } from "@/lib/session";
import { InvitePeople } from "./invite-people";
import { MemberList } from "./member-list";

export default function MembersPage({
  params,
}: PageProps<"/w/[slug]/members">) {
  return (
    <Suspense fallback={<ListSkeleton title="Members" search />}>
      <Members params={params} />
    </Suspense>
  );
}

async function Members({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { actor, workspace } = await requireWorkspace(slug);
  // The UI hides admin controls from others; core enforces the same rule on every action.
  const isAdmin = can(actor, "members.manage");
  const [members, invites] = await Promise.all([
    listMembers(actor),
    isAdmin ? listPendingInvitations(actor) : Promise.resolve([]),
  ]);

  return (
    <main className="@container flex flex-col gap-5">
      <header className="flex min-h-9 items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Members</h1>
        {isAdmin && <InvitePeople slug={slug} workspace={workspace.name} />}
      </header>

      {invites.length > 0 && (
        <Card
          icon={<MailIcon aria-hidden="true" />}
          title="Open invites"
          about={invites.length}
        >
          <ul>
            {invites.map((invite) => (
              <li
                key={invite.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t px-4 py-3 text-sm"
              >
                <div className="min-w-0 flex-[1_1_16rem]">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
                    <span className="min-w-0 wrap-anywhere">
                      {invite.email}
                    </span>
                    {invite.expired && <Badge variant="warning">Expired</Badge>}
                  </p>
                  <p className="text-[13px] wrap-anywhere text-muted-foreground">
                    {ROLE_CONFIG[invite.role].label} · invited by{" "}
                    {invite.invitedBy} · the link{" "}
                    {invite.expired ? "stopped working on" : "works until"}{" "}
                    {invite.expiresAt.toISOString().slice(0, 10)}
                  </p>
                </div>
                {/* A new link and a fresh 7 days: for "I never got it" and expired invites. */}
                <ActionForm
                  action={resendInvitationAction}
                  hidden={{ slug, invitationId: invite.id }}
                  label="Resend"
                  about={`the invite to ${invite.email}`}
                  pendingLabel="Sending…"
                  variant="secondary"
                />
                <ActionForm
                  action={revokeInvitationAction}
                  hidden={{ slug, invitationId: invite.id }}
                  label="Revoke"
                  about={`the invite to ${invite.email}`}
                  variant="secondary"
                />
              </li>
            ))}
          </ul>
        </Card>
      )}

      <MemberList
        slug={slug}
        meId={actor.id}
        isAdmin={isAdmin}
        members={members.map(({ userId, name, email, role }) => ({
          userId,
          name,
          email,
          role,
        }))}
      />

      <Card title="What each role can do">
        <dl className="flex flex-col gap-3 border-t px-4 py-4 text-sm">
          {MEMBER_ROLES.map((role) => (
            <div key={role} className="flex flex-col @xl:flex-row @xl:gap-4">
              <dt className="w-24 shrink-0 font-medium">
                {ROLE_CONFIG[role].label}
              </dt>
              <dd className="text-pretty text-muted-foreground">
                {ROLE_CONFIG[role].means}
              </dd>
            </div>
          ))}
        </dl>
      </Card>
    </main>
  );
}
