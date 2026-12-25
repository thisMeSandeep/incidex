"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

/** Browsers allow only so many changes of the address in a row. */
const TYPING_MS = 250;

/**
 * State that is applied at once and copied to the URL a moment later. Through the browser's
 * history, not the router: the page is not rendered again. It replaces, so Back leaves the page.
 * Several can share one address: `write` changes only its own parameters.
 */
export function useAddressState<T extends object>(
  read: (params: URLSearchParams) => T,
  write: (search: string, state: T) => string,
): [T, (next: Partial<T>) => void] {
  const params = useSearchParams();
  const [state, setState] = useState(() => read(params));
  const latest = useRef(state);
  const writeRef = useRef(write);
  writeRef.current = write;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // On another page, the address is not ours to change.
  useEffect(() => () => clearTimeout(timer.current), []);
  // Back to another tab of this page: that address has the choices of its time. What the person
  // chose last stays, so the address follows.
  useEffect(() => {
    const page = window.location.pathname;
    const onBack = () =>
      // After the router's own answer to the same event.
      setTimeout(() => {
        if (window.location.pathname === page) put();
      });
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
    function put() {
      const { pathname, search } = window.location;
      const kept = writeRef.current(search, latest.current);
      if (kept !== search) {
        window.history.replaceState(null, "", pathname + kept);
      }
    }
  }, []);
  const change = useCallback((next: Partial<T>) => {
    latest.current = { ...latest.current, ...next };
    setState(latest.current);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const { pathname, search } = window.location;
      window.history.replaceState(
        null,
        "",
        pathname + writeRef.current(search, latest.current),
      );
    }, TYPING_MS);
  }, []);
  return [state, change];
}
