"use client";

import { ErrorProblem } from "@/components/error-problem";
import { Logo } from "@/components/logo";
import { ProblemPage } from "@/components/problem";

/** For pages outside a workspace, and for a workspace whose frame itself failed. */
export default function ErrorPage(props: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <ProblemPage logo={<Logo className="h-6" />}>
      <ErrorProblem {...props} />
    </ProblemPage>
  );
}
