"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

/**
 * Ends the session. Only a confirmed sign-out leaves the page: going to /sign-in after a
 * failed one would look signed out while the session still works, on a shared computer too.
 * `next`: where to land after logging in again, e.g. as someone else.
 */
export function useSignOut(next?: string) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    // Deletes the session row on the server and clears the cookie. Offline, it throws.
    const failed = await authClient.signOut().then(
      (result) => Boolean(result.error),
      () => true,
    );
    if (failed) {
      setPending(false);
      toast.error(
        "You are still signed in: Incidex could not be reached. Check your connection and try again.",
      );
      return;
    }
    router.replace(
      next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in",
    );
    router.refresh();
  }

  return { pending, signOut };
}

export function SignOutButton({ next }: { next?: string }) {
  const { pending, signOut } = useSignOut(next);
  return (
    <Button
      type="button"
      onClick={signOut}
      disabled={pending}
      variant="outline"
      size="sm"
    >
      {pending ? "Signing out…" : "Sign out"}
    </Button>
  );
}
