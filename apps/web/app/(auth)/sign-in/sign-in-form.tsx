"use client";

import { firstFieldErrors, signInSchema } from "@incidex/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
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

export function SignInForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);
  // Set when the password was right but the address is not confirmed yet.
  const [unverifiedEmail, setUnverifiedEmail] = useState<string>();

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(undefined);
    setUnverifiedEmail(undefined);

    const parsed = signInSchema.safeParse(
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
    const { error } = await authClient.signIn.email({
      ...parsed.data,
      // Used if Better Auth sends a fresh confirmation link (unconfirmed address).
      callbackURL: verifyEmailCallbackURL(next),
    });
    if (error) {
      setPending(false);
      if (error.code === "EMAIL_NOT_VERIFIED") {
        // Only shown after a correct password, so it reveals nothing to a stranger.
        setUnverifiedEmail(parsed.data.email);
        return;
      }
      setFormError(
        error.code === "INVALID_EMAIL_OR_PASSWORD"
          ? // One message for both, so the form does not reveal which accounts exist.
            "Email or password is incorrect."
          : (error.message ?? "Log-in failed. Try again."),
      );
      return;
    }
    router.replace(next);
    router.refresh();
  }

  return (
    <>
      <AuthHeading title="Log in to Incidex" />
      <GithubButton next={next} />
      <OrDivider />
      <form
        method="dialog"
        onSubmit={onSubmit}
        noValidate
        className="flex flex-col gap-4"
      >
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          error={fieldErrors.email}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          error={fieldErrors.password}
        />
        <FormError message={formError} />
        <SubmitButton pending={pending}>
          {pending ? "Logging in…" : "Log in"}
        </SubmitButton>
      </form>
      {unverifiedEmail && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning-tint p-3 text-sm"
        >
          <p>
            Confirm your email first. We just sent a new link to{" "}
            <strong>{unverifiedEmail}</strong>; it can take a minute or two.
          </p>
          <ResendVerification email={unverifiedEmail} next={next} justSent />
        </div>
      )}
      <p className="text-center text-sm text-muted-foreground">
        New to Incidex?{" "}
        <Link
          href={`/sign-up?next=${encodeURIComponent(next)}`}
          className="font-medium text-foreground underline underline-offset-4"
        >
          Create an account
        </Link>
      </p>
    </>
  );
}
