import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { requireUser } from "@/lib/session";
import { SignOutButton } from "./sign-out-button";

/**
 * The app area's frame. The header is static; only the part that needs the session streams
 * in. Every page also calls requireUser() itself (see lib/session.ts for why).
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <Link href="/home" className="font-semibold">
          Incidex
        </Link>
        <Suspense fallback={null}>
          <UserMenu />
        </Suspense>
      </header>
      {children}
    </>
  );
}

async function UserMenu() {
  const user = await requireUser();
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="text-zinc-600 dark:text-zinc-400">{user.email}</span>
      <SignOutButton />
    </div>
  );
}
