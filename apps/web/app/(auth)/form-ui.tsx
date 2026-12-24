"use client";

// Small building blocks shared by the sign-in and sign-up forms.
import { EyeIcon, EyeOffIcon } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import { useHydrated } from "@/lib/use-hydrated";

export function Field({
  label,
  name,
  type = "text",
  autoComplete,
  defaultValue,
  hint,
  error,
}: {
  label: string;
  name: string;
  type?: string;
  autoComplete?: string;
  defaultValue?: string;
  /** A rule worth knowing before typing. An error takes its place. */
  hint?: string;
  error?: string;
}) {
  // Not the name: Next.js keeps the page you came from in the document, hidden, and sign-in
  // and sign-up share field names.
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  const [shown, setShown] = useState(false);
  const isPassword = type === "password";
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <div className="relative">
        <Input
          id={id}
          name={name}
          type={isPassword && shown ? "text" : type}
          autoComplete={autoComplete}
          defaultValue={defaultValue}
          aria-invalid={Boolean(error)}
          aria-describedby={note ? noteId : undefined}
          className={
            isPassword ? "w-full pr-10 pointer-coarse:pr-12" : "w-full"
          }
        />
        {isPassword && (
          <button
            type="button"
            aria-label={shown ? "Hide password" : "Show password"}
            onClick={() => setShown(!shown)}
            className="absolute inset-y-0 right-0 flex w-10 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 ease-quiet hover:text-foreground focus-visible:-outline-offset-4 pointer-coarse:w-12 [&_svg]:size-4"
          >
            {shown ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        )}
      </div>
      {note && (
        <span
          id={noteId}
          className={`text-xs ${error ? "text-destructive-foreground" : "text-muted-foreground"}`}
        >
          {note}
        </span>
      )}
    </div>
  );
}

/** After a refused submit: to the first field that needs changing, in the order shown. */
export function focusFirstError(
  form: HTMLFormElement,
  errors: Record<string, string>,
) {
  for (const field of form.elements) {
    if (field instanceof HTMLInputElement && errors[field.name]) {
      field.focus();
      return;
    }
  }
}

/**
 * Waits for our JavaScript, which these forms need: disabled, it holds back the Enter key too.
 * The forms also have method="dialog": outside a <dialog>, a submit that skips our onSubmit (as
 * some password managers do) then does nothing. The default would put the password in the address.
 */
export function SubmitButton({
  pending,
  children,
}: {
  pending: boolean;
  children: string;
}) {
  const hydrated = useHydrated();
  return (
    <Button type="submit" disabled={pending || !hydrated} className="w-full">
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
  const hydrated = useHydrated();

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
        disabled={pending || !hydrated}
        variant="outline"
        className="w-full"
      >
        {/* A mask, not an image: the file is black, and this follows the text colour. */}
        <span
          aria-hidden="true"
          className="size-4 bg-current mask-[url(/github.svg)] mask-contain mask-no-repeat"
        />
        Continue with GitHub
      </Button>
      <FormError message={error} />
    </div>
  );
}

/** Between the GitHub button and the email form. */
export function OrDivider() {
  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      or with email
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}
