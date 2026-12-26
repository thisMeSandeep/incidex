"use client";

import { useLayoutEffect } from "react";
import { ErrorProblem } from "@/components/error-problem";
import { Logo } from "@/components/logo";
import { ProblemPage } from "@/components/problem";
import "./globals.css";

/**
 * The root layout itself failed, and this page stands in for it: its own <html>, styles and
 * theme, and the system font, because the layout that loads Geist is what broke.
 */
export default function GlobalError(props: {
  error: unknown;
  retry: () => void;
}) {
  useLayoutEffect(() => {
    let theme: string | null = null;
    try {
      theme = localStorage.getItem("theme"); // Written by next-themes.
    } catch {}
    const dark =
      theme === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
        : theme !== "light"; // Dark is the default, as in components/theme.tsx.
    document.documentElement.classList.toggle("dark", dark);
  }, []);
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <body className="flex min-h-full flex-col">
        <title>Incidex</title>
        <ProblemPage logo={<Logo className="h-6" />}>
          <ErrorProblem {...props} />
        </ProblemPage>
      </body>
    </html>
  );
}
