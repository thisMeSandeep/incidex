// Tool results and errors, as the agent reads them. An error says what to do next.
import { CoreError, NotFound, ValidationFailed } from "@incidex/core";
import type { CallToolResult } from "@modelcontextprotocol/server";
import type { z } from "zod";

/** A value as a tool result. Dates become ISO strings. */
export function success(value: unknown): CallToolResult {
  return text(JSON.stringify(value));
}

/**
 * A thrown error as a tool result. Errors are never left to the SDK, which would send any
 * error's message to the model: an unexpected one (a failed query) contains SQL, so it goes
 * to the log only. A CoreError's message is written for the caller.
 */
export function failure(error: unknown, { isWrite }: { isWrite: boolean }) {
  if (error instanceof ValidationFailed) return badInput(error.fieldErrors);
  if (error instanceof NotFound) {
    // The same for an unknown id and another workspace's: nothing about others leaks.
    return problem(
      `${error.message}. Check the id: list_incidents shows the incidents you can see.`,
    );
  }
  if (error instanceof CoreError) return problem(error.message);

  console.error("Unexpected error in a tool call", error);
  return problem(
    `Incidex could not handle this call because of a problem on its side, not with your input. ${
      isWrite
        ? "It may or may not have been saved: try again in a minute with the same idempotencyKey and the same arguments, which can't save it twice."
        : "Try again in a minute."
    } If it keeps failing, tell the person you are working with.`,
  );
}

export function rateLimited(allowance: string, retryAfterSeconds: number) {
  return problem(
    `Too many calls: this token may make ${allowance}. Nothing was done. Wait ${retryAfterSeconds} second${retryAfterSeconds === 1 ? "" : "s"}, then call again. If you are repeating the same call, stop and rethink.`,
  );
}

/** Arguments that failed the tool's schema: every problem, not just the first. */
export function invalidArguments(error: z.ZodError, allowed: string[]) {
  const problems: Record<string, string> = {};
  for (const issue of error.issues) {
    if (issue.code === "unrecognized_keys") {
      // A key can be as long as the request; do not send all of that back.
      const names = issue.keys.slice(0, 5).map((k) => k.slice(0, 50));
      problems[names.join(", ")] =
        `unknown argument. Allowed: ${allowed.join(", ")}`;
    } else {
      // The argument's name only: "severity.0" would puzzle a caller that sent one value.
      const field = String(issue.path[0] ?? "arguments");
      problems[field] ??= issue.message;
    }
  }
  return badInput(problems);
}

function badInput(problems: Record<string, string>) {
  const lines = Object.entries(problems).map(
    ([field, message]) => `- ${field}: ${message}`,
  );
  return problem(
    `Nothing was done. Fix these arguments and call again:\n${lines.join("\n")}`,
  );
}

function problem(message: string): CallToolResult {
  return { ...text(message), isError: true };
}

function text(value: string): CallToolResult {
  return { content: [{ type: "text", text: value }] };
}
