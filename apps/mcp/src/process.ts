// Shared by the two entry points (stdio.ts, http.ts).
import { relative, resolve } from "node:path";

/** Ends the process with a message for the person who started it. */
export function stop(message: string): never {
  console.error(`Incidex MCP server: ${message}`);
  process.exit(1);
}

/**
 * Stops unless started inside Incidex. Bun has already loaded .env from the folder it was
 * started in: from another project, that is the other project's DATABASE_URL.
 */
export function requireIncidexFolder(entry: "stdio.ts" | "http.ts"): void {
  const appDir = resolve(import.meta.dirname, "..");
  const root = resolve(appDir, "../..");
  if (relative(root, process.cwd()).startsWith("..")) {
    stop(
      `Started from ${process.cwd()}, outside Incidex. Use: bun --cwd ${appDir} src/${entry}`,
    );
  }
}
