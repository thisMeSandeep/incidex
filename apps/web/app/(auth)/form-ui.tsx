"use client";

// Small building blocks shared by the sign-in and sign-up forms.
import { useState } from "react";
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
  const errorId = `${name}-error`;
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <input
        name={name}
        type={type}
        autoComplete={autoComplete}
        defaultValue={defaultValue}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal aria-invalid:border-red-500 dark:border-zinc-700"
      />
      {error && (
        <span id={errorId} className="text-xs font-normal text-red-600">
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
    <button
      type="submit"
      disabled={pending}
      className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
    >
      {children}
    </button>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm text-red-600">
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
      <button
        type="button"
        onClick={signInWithGithub}
        disabled={pending}
        className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-900"
      >
        Continue with GitHub
      </button>
      <FormError message={error} />
    </div>
  );
}
