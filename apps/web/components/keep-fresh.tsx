"use client";

import { useRouter } from "next/navigation";
import { useWhileVisible } from "@/lib/use-while-visible";

/**
 * Reloads a page's data while someone looks at it: these pages have no live connection. Only
 * once the server answers, because a refresh that fails would replace the page with the
 * browser's error page (during a deploy, for example). Not for pages with a form to fill in.
 */
export function KeepFresh() {
  const router = useRouter();
  useWhileVisible(async () => {
    const up = await fetch("/api/health", { cache: "no-store" }).then(
      (response) => response.ok,
      () => false,
    );
    if (up) router.refresh();
  });
  return null;
}
