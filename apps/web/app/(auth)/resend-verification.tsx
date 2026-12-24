"use client";

import { firstFieldErrors, resendVerificationSchema } from "@incidex/shared";
import { type SubmitEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { verifyEmailCallbackURL } from "@/lib/auth-urls";
import { useHydrated } from "@/lib/use-hydrated";
import { Field, FormError } from "./form-ui";

// Better Auth allows 3 sends per minute per IP on this endpoint; one per minute in the UI
// keeps people well inside that, and gives the last email time to arrive.
const COOLDOWN_SECONDS = 60;

/**
 * "Send a new confirmation link". With `email`, a button for that address (after sign-up or
 * log-in); without, a form that asks for it (on an expired-link page).
 *
 * The answer is the same whether or not the address has an account waiting for confirmation,
 * so this cannot be used to find out which addresses are registered.
 */
export function ResendVerification({
  email,
  next,
  justSent = false,
}: {
  email?: string;
  next: string;
  /** An email was sent a moment ago, so start with the wait. */
  justSent?: boolean;
}) {
  const [cooldown, setCooldown] = useState(justSent ? COOLDOWN_SECONDS : 0);
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string>();
  const [error, setError] = useState<string>();
  const [fieldError, setFieldError] = useState<string>();
  const hydrated = useHydrated();

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    const parsed = resendVerificationSchema.safeParse(
      email ? { email } : Object.fromEntries(new FormData(event.currentTarget)),
    );
    if (!parsed.success) {
      setFieldError(firstFieldErrors(parsed.error).email);
      return;
    }
    setFieldError(undefined);

    setPending(true);
    const result = await authClient.sendVerificationEmail({
      email: parsed.data.email,
      callbackURL: verifyEmailCallbackURL(next),
    });
    setPending(false);
    if (result.error) {
      setError(
        result.error.status === 429
          ? "Too many requests. Wait a minute, then try again."
          : "Something went wrong. Try again in a minute.",
      );
      return;
    }
    setSentTo(parsed.data.email);
    setCooldown(COOLDOWN_SECONDS);
  }

  const label = pending
    ? "Sending…"
    : cooldown > 0
      ? `Send again in ${cooldown}s`
      : email
        ? "Resend email"
        : "Send a new link";

  return (
    <form
      method="dialog"
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-3"
    >
      {!email && (
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          error={fieldError}
        />
      )}
      <Button
        type="submit"
        disabled={pending || cooldown > 0 || !hydrated}
        // On its own page this is the main action; under other text it is a second try.
        variant={email ? "outline" : "default"}
        size={email ? "sm" : "default"}
        className={email ? undefined : "w-full"}
      >
        {label}
      </Button>
      {sentTo && (
        <p role="status" className="text-sm text-success-foreground">
          If {sentTo} has an account waiting for confirmation, a new link is on
          its way.
        </p>
      )}
      <FormError message={error} />
    </form>
  );
}
