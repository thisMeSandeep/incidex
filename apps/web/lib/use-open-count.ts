import { usePathname } from "next/navigation";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useWhileVisible } from "@/lib/use-while-visible";

/** A count and when the server read it, so an equal number read later still counts as news. */
export interface OpenCount {
  count: number;
  at: number;
}

/**
 * How many incidents are open. Asked again on every page change and once a minute; when that
 * fails, the last number stays.
 */
export function useOpenCount(slug: string, fromServer: OpenCount): number {
  const pathname = usePathname();
  const [shown, setShown] = useState(fromServer);
  const [adopted, setAdopted] = useState(fromServer.at);
  // The layout was rendered again (another workspace, or an action that refreshed the page).
  if (fromServer.at !== adopted) {
    setAdopted(fromServer.at);
    setShown(fromServer);
  }

  const latest = useRef(0);
  const load = useEffectEvent(async () => {
    latest.current += 1;
    const mine = latest.current;
    const response = await fetch(`/api/w/${slug}/open-incidents`).catch(
      () => undefined,
    );
    if (!response?.ok) return;
    const { count } = (await response.json()) as { count: number };
    // An answer that a later question overtook is out of date.
    if (mine === latest.current) setShown({ count, at: Date.now() });
  });
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    load();
  }, [pathname]);
  useWhileVisible(() => load());

  return shown.count;
}
