import { getInvitationPreview, getSessionUser, NotFound } from "@incidex/core";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { acceptInvitationAction } from "@/actions/invitations";
import { ActionForm } from "@/components/action-form";
import { Logo } from "@/components/logo";
import { buttonVariants } from "@/components/ui/button";

// Public: the person may not have an account yet. The token in the URL is the only key.
export default function InvitePage({ params }: PageProps<"/invite/[token]">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-4 py-16">
      <Link href="/" className="mb-2 self-start">
        <Logo className="h-6" />
      </Link>
      <Suspense
        fallback={<p className="text-sm text-muted-foreground">Loading…</p>}
      >
        <Invite params={params} />
      </Suspense>
    </main>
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
      <h1 className="text-2xl font-semibold">Join {invite.workspaceName}</h1>
      <p className="text-muted-foreground">
        {invite.invitedBy} invited <strong>{invite.email}</strong> to join as{" "}
        {invite.role}.
      </p>

      {invite.status !== "pending" ? (
        <p className="text-sm text-destructive-foreground">
          This invite has{" "}
          {invite.status === "expired" ? "expired" : `been ${invite.status}`}.
          Ask an admin of {invite.workspaceName} for a new one.
        </p>
      ) : !user ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm">
            Sign up or log in as {invite.email} to accept.
          </p>
          <div className="flex gap-2">
            <Link
              href={`/sign-up?next=${encodeURIComponent(here)}&email=${encodeURIComponent(invite.email)}`}
              className={buttonVariants()}
            >
              Sign up
            </Link>
            <Link
              href={`/sign-in?next=${encodeURIComponent(here)}`}
              className={buttonVariants({ variant: "outline" })}
            >
              Log in
            </Link>
          </div>
        </div>
      ) : user.email.toLowerCase() !== invite.email ? (
        <p className="text-sm text-destructive-foreground">
          You are logged in as {user.email}, but this invite is for{" "}
          {invite.email}. Log out and log in with that address to accept it.
        </p>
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
