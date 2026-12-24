import { getInvitationPreview, getSessionUser, NotFound } from "@incidex/core";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { acceptInvitationAction } from "@/actions/invitations";
import { ActionForm } from "@/components/action-form";
import { AuthFrame, AuthHeading, AuthSkeleton } from "@/components/auth-frame";
import { SignOutButton } from "@/components/sign-out-button";
import { buttonVariants } from "@/components/ui/button";

// Public: the person may not have an account yet. The token in the URL is the only key.
export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <AuthFrame>
      <Suspense fallback={<AuthSkeleton rows={2} />}>
        <Invite params={params} />
      </Suspense>
    </AuthFrame>
  );
}

async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await getInvitationPreview(token).catch((error) => {
    if (error instanceof NotFound) notFound();
    throw error;
  });
  const user = await getSessionUser(await headers());
  const here = `/invite/${token}`;

  return (
    <>
      <AuthHeading title={`Join ${invite.workspaceName}`}>
        {invite.invitedBy} invited{" "}
        <strong className="font-medium text-foreground">{invite.email}</strong>{" "}
        to join as {invite.role}.
      </AuthHeading>

      {invite.status !== "pending" ? (
        <p className="text-sm text-destructive-foreground">
          This invite has{" "}
          {invite.status === "expired" ? "expired" : `been ${invite.status}`}.
          Ask an admin of {invite.workspaceName} for a new one.
        </p>
      ) : !user ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm">
            Sign up or log in as {invite.email} to accept.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Link
              href={`/sign-up?next=${encodeURIComponent(here)}&email=${encodeURIComponent(invite.email)}`}
              className={`${buttonVariants()} w-full`}
            >
              Sign up
            </Link>
            <Link
              href={`/sign-in?next=${encodeURIComponent(here)}`}
              className={`${buttonVariants({ variant: "outline" })} w-full`}
            >
              Log in
            </Link>
          </div>
        </div>
      ) : user.email.toLowerCase() !== invite.email ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-destructive-foreground">
            You are logged in as {user.email}, but this invite is for{" "}
            {invite.email}. Sign out, then log in with that address to accept
            it.
          </p>
          <SignOutButton next={here} />
        </div>
      ) : (
        <ActionForm
          action={acceptInvitationAction}
          hidden={{ invitationId: invite.id }}
          label="Accept and join"
          pendingLabel="Joining…"
        />
      )}
    </>
  );
}
