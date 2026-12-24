"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    // Deletes the session row on the server and clears the cookie.
    await authClient.signOut();
    router.replace("/sign-in");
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
