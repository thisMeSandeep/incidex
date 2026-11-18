import { Suspense } from "react";
import { requireUser } from "@/lib/session";

// Placeholder for the app area; step 1.4 sends people to their workspace instead.
export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-16">
      <Suspense fallback={<p className="text-sm text-zinc-500">Loading…</p>}>
        <Welcome />
      </Suspense>
    </main>
  );
}

async function Welcome() {
  const user = await requireUser();
  return (
    <>
      <h1 className="text-2xl font-semibold">Welcome, {user.name}</h1>
      <p className="text-zinc-600 dark:text-zinc-400">
        Your workspace arrives in the next step.
      </p>
    </>
  );
}
