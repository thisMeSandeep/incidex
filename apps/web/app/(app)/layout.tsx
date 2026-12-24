import Link from "next/link";
import { type ReactNode, Suspense } from "react";
import { Logo } from "@/components/logo";
import { SignOutButton } from "@/components/sign-out-button";
import { ThemeMenu } from "@/components/theme";
import { requireUser } from "@/lib/session";

/**
 * The app area's frame. The header is static; only the part that needs the session streams
 * in. Every page also calls requireUser() itself (see lib/session.ts for why).
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <Link href="/home" className="shrink-0">
          <Logo />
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
    <div className="flex min-w-0 items-center gap-3 text-sm">
      <span className="truncate text-muted-foreground">{user.email}</span>
      <ThemeMenu />
      <SignOutButton />
    </div>
  );
}
