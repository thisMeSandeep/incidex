"use client";

import { TriangleAlertIcon, WifiOffIcon } from "lucide-react";
import { useEffect, useSyncExternalStore, useTransition } from "react";
import { Problem } from "@/components/problem";
import { Button } from "@/components/ui/button";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/**
 * Something threw while a page was shown. In production the browser gets no message for a
 * server error, only a digest: the same one is in the server's log, so it is shown to pass on.
 */
export function ErrorProblem({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  const [trying, startTrying] = useTransition();
  const online = useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest =
    error instanceof Error && "digest" in error ? String(error.digest) : "";

  return (
    <Problem
      icon={
        online ? (
          <TriangleAlertIcon aria-hidden="true" />
        ) : (
          <WifiOffIcon aria-hidden="true" />
        )
      }
      title={online ? "This page could not be shown" : "You are offline"}
      actions={
        // Offline, a retry would leave Incidex for the browser's own error page.
        <Button onClick={() => startTrying(retry)} disabled={trying || !online}>
          {trying ? "Trying again…" : "Try again"}
        </Button>
      }
    >
      <p role="alert">
        {online
          ? "Something went wrong on our side, or the connection dropped. What was saved before is safe."
          : "What was saved before is safe. You can try again when you are back online."}
      </p>
      {digest && <p>If it keeps happening, pass on this reference: {digest}</p>}
    </Problem>
  );
}
