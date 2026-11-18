"use client";

import { firstFieldErrors, signInSchema } from "@incidex/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type SubmitEvent, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { safeNext } from "@/lib/safe-next";
import { Field, FormError, GithubButton, SubmitButton } from "../form-ui";

export function SignInForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get("next"));

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(undefined);

    const parsed = signInSchema.safeParse(
      Object.fromEntries(new FormData(event.currentTarget)),
    );
    if (!parsed.success) {
      setFieldErrors(firstFieldErrors(parsed.error));
      return;
    }
    setFieldErrors({});

    setPending(true);
    const { error } = await authClient.signIn.email({
      ...parsed.data,
      // Used if Better Auth sends a fresh confirmation link (unconfirmed address).
      callbackURL: `${window.location.origin}${next}`,
    });
    if (error) {
      setPending(false);
      setFormError(
        error.code === "INVALID_EMAIL_OR_PASSWORD"
          ? // One message for both, so the form does not reveal which accounts exist.
            "Email or password is incorrect."
          : error.code === "EMAIL_NOT_VERIFIED"
            ? "Confirm your email first. We sent you a new link."
            : (error.message ?? "Log-in failed. Try again."),
      );
      return;
    }
    router.replace(next);
    router.refresh();
  }

  return (
    <>
      <h1 className="text-2xl font-semibold">Log in to Incidex</h1>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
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
      <GithubButton next={next} />
      <p className="text-sm text-zinc-600 dark:text-zinc-400">
        New to Incidex?{" "}
        <Link
          href={`/sign-up?next=${encodeURIComponent(next)}`}
          className="font-medium underline"
        >
          Create an account
        </Link>
      </p>
    </>
  );
}
