"use client";

import { firstFieldErrors, signUpSchema } from "@incidex/shared";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type SubmitEvent, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { verifyEmailCallbackURL } from "@/lib/auth-urls";
import { safeNext } from "@/lib/safe-next";
import { Field, FormError, GithubButton, SubmitButton } from "../form-ui";
import { ResendVerification } from "../resend-verification";

export function SignUpForm() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const invitedEmail = params.get("email") ?? undefined;

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string>();

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(undefined);

    // Same schema the server-side rules come from (packages/shared).
    const parsed = signUpSchema.safeParse(
      Object.fromEntries(new FormData(event.currentTarget)),
    );
    if (!parsed.success) {
      setFieldErrors(firstFieldErrors(parsed.error));
      return;
    }
    setFieldErrors({});

    setPending(true);
    const { error } = await authClient.signUp.email({
      ...parsed.data,
      // Where the confirmation link lands: /verify-email, then `next`, logged in.
      callbackURL: verifyEmailCallbackURL(next),
    });
    setPending(false);
    if (error) {
      setFormError(
        error.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"
          ? "An account with this email already exists. Log in instead."
          : (error.message ?? "Sign-up failed. Try again."),
      );
      return;
    }
    // No session yet: the address must be confirmed first.
    setSentTo(parsed.data.email);
  }

  if (sentTo) {
    return (
      <>
        <h1 className="text-2xl font-semibold">Check your inbox</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          We sent a confirmation link to <strong>{sentTo}</strong>. Open it to
          finish creating your account. It expires in 24 hours.
        </p>
        <div className="flex flex-col gap-2 text-sm text-zinc-600 dark:text-zinc-400">
          <p className="font-medium text-zinc-900 dark:text-zinc-100">
            No email?
          </p>
          <p>
            It can take a minute or two. Check your spam folder, then send it
            again.
          </p>
          <ResendVerification email={sentTo} next={next} justSent />
          <p>
            Wrong address?{" "}
            <button
              type="button"
              onClick={() => setSentTo(undefined)}
              className="font-medium underline"
            >
              Sign up again
            </button>
          </p>
        </div>
      </>
    );
  }

  return (
    <>
      <h1 className="text-2xl font-semibold">Create your account</h1>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <Field
          label="Name"
          name="name"
          autoComplete="name"
          error={fieldErrors.name}
        />
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={invitedEmail}
          error={fieldErrors.email}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          error={fieldErrors.password}
        />
        <FormError message={formError} />
        <SubmitButton pending={pending}>
          {pending ? "Creating account…" : "Sign up"}
        </SubmitButton>
      </form>
      <GithubButton next={next} />
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        Already have an account?{" "}
        <Link
          href={`/sign-in?next=${encodeURIComponent(next)}`}
          className="font-medium underline"
        >
          Log in
        </Link>
      </p>
    </>
  );
}
