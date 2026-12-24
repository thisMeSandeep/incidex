"use client";

import { ErrorProblem } from "@/components/error-problem";

/** Inside the workspace's frame, so the sidebar still works. */
export default function WorkspaceErrorPage(props: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <main>
      <ErrorProblem {...props} />
    </main>
  );
}
