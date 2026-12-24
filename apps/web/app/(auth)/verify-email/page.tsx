import { LinkIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AuthHeading, AuthSkeleton } from "@/components/auth-frame";
import { safeNext } from "@/lib/safe-next";
import { ResendVerification } from "../resend-verification";

/**
 * Where every confirmation link lands (public). Better Auth's /api/auth/verify-email checks
 * the token, then redirects here: with no `error` the address is confirmed and the person is
 * logged in, so they go on to `next`; otherwise the link was expired or invalid, and they can
 * ask for a new one without logging in.
 */
export default function VerifyEmailPage({
  searchParams,
}: PageProps<"/verify-email">) {
  return (
    <Suspense fallback={<AuthSkeleton rows={3} />}>
      <VerifyEmail searchParams={searchParams} />
    </Suspense>
  );
}

const MESSAGES: Record<string, { title: string; body: string }> = {
  TOKEN_EXPIRED: {
    title: "This link has expired",
    body: "Confirmation links work for 24 hours. Enter your email and we'll send you a new one.",
  },
  INVALID_TOKEN: {
    title: "This link doesn't work",
    body: "It may have been copied incompletely. Enter your email and we'll send you a new one.",
  },
};

const FALLBACK = {
  title: "We couldn't confirm your email",
  body: "Enter your email and we'll send you a new confirmation link.",
};

async function VerifyEmail({
  searchParams,
}: {
  searchParams: PageProps<"/verify-email">["searchParams"];
}) {
  const query = await searchParams;
  const error = typeof query.error === "string" ? query.error : undefined;
  const next = safeNext(typeof query.next === "string" ? query.next : null);
  if (!error) redirect(next);

  const { title, body } = MESSAGES[error] ?? FALLBACK;
  return (
    <>
      <AuthHeading icon={<LinkIcon />} title={title}>
        {body}
      </AuthHeading>
      <ResendVerification next={next} />
      <p className="text-center text-sm text-muted-foreground">
        Already confirmed?{" "}
        <Link
          href={`/sign-in?next=${encodeURIComponent(next)}`}
          className="font-medium text-foreground underline underline-offset-4"
        >
          Log in
        </Link>
      </p>
    </>
  );
}
