"use client";

import {
  firstFieldErrors,
  PASSWORD_MIN_LENGTH,
  signUpSchema,
} from "@incidex/shared";
import { MailIcon } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type SubmitEvent, useState } from "react";
import { AuthHeading } from "@/components/auth-frame";
import { authClient } from "@/lib/auth-client";
import { verifyEmailCallbackURL } from "@/lib/auth-urls";
import { safeNext } from "@/lib/safe-next";
import {
  Field,
  FormError,
  focusFirstError,
  GithubButton,
  OrDivider,
  SubmitButton,
} from "../form-ui";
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
      const errors = firstFieldErrors(parsed.error);
      setFieldErrors(errors);
      focusFirstError(event.currentTarget, errors);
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
        <AuthHeading icon={<MailIcon />} title="Check your inbox">
          We sent a confirmation link to{" "}
          <strong className="font-medium text-foreground">{sentTo}</strong>.
          Open it to finish creating your account. It expires in 24 hours.
        </AuthHeading>
        <div className="flex flex-col gap-3 border-t pt-6 text-sm text-muted-foreground">
          <p className="font-medium text-foreground">No email?</p>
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
              className="cursor-pointer font-medium text-foreground underline underline-offset-4"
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
      <AuthHeading title="Create your account">
        {invitedEmail
          ? `Your invite is for ${invitedEmail}, so sign up with that address.`
          : "One live page per incident, for your team and its AI agents."}
      </AuthHeading>
      <GithubButton next={next} />
      <OrDivider />
      <form
        method="dialog"
        onSubmit={onSubmit}
        noValidate
        className="flex flex-col gap-4"
      >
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
          hint={`At least ${PASSWORD_MIN_LENGTH} characters.`}
          error={fieldErrors.password}
        />
        <FormError message={formError} />
        <SubmitButton pending={pending}>
          {pending ? "Creating account…" : "Sign up"}
        </SubmitButton>
      </form>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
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
