"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

/** `next`: where to land after logging in again, e.g. as someone else. */
export function SignOutButton({ next }: { next?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    // Deletes the session row on the server and clears the cookie.
    await authClient.signOut();
    router.replace(
      next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in",
    );
    router.refresh();
  }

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
