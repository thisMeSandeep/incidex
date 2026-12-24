"use client";

// Small building blocks shared by the sign-in and sign-up forms.
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";

export function Field({
  label,
  name,
  type = "text",
  autoComplete,
  defaultValue,
  error,
}: {
  label: string;
  name: string;
  type?: string;
  autoComplete?: string;
  defaultValue?: string;
  error?: string;
}) {
  // Not the name: Next.js keeps the page you came from in the document, hidden, and sign-in
  // and sign-up share field names.
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <Input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        defaultValue={defaultValue}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
      />
      {error && (
        <span
          id={errorId}
          className="text-xs font-normal text-destructive-foreground"
        >
          {error}
        </span>
      )}
    </label>
  );
}

export function SubmitButton({
  pending,
  children,
}: {
  pending: boolean;
  children: string;
}) {
  return (
    <Button type="submit" disabled={pending} className="w-full">
      {children}
    </Button>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm text-destructive-foreground">
      {message}
    </p>
  );
}

/** `next` is where to land after GitHub sends the user back (already made safe). */
export function GithubButton({ next }: { next: string }) {
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function signInWithGithub() {
    setPending(true);
    setError(undefined);
    // Redirects the browser to GitHub; on return, Better Auth creates or links the user.
    const result = await authClient.signIn.social({
      provider: "github",
      callbackURL: `${window.location.origin}${next}`,
    });
    if (result.error) {
      setPending(false);
      setError(
        result.error.code === "PROVIDER_NOT_FOUND"
          ? "GitHub login is not configured on this server."
          : (result.error.message ?? "GitHub login failed."),
      );
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        onClick={signInWithGithub}
        disabled={pending}
        variant="outline"
        className="w-full"
      >
        Continue with GitHub
      </Button>
      <FormError message={error} />
    </div>
  );
}
