import { CoreError } from "@incidex/core";
import type { CallToolResult } from "@modelcontextprotocol/server";

/**
 * Runs a tool and turns its value into a tool result. Dates become ISO strings.
 *
 * Errors are caught here because the SDK would send any thrown error's message to the model,
 * and an unexpected one (a failed query) contains SQL. A CoreError's message is written for
 * the caller; anything else goes to the log only. Step 3.4 makes the messages richer.
 */
export async function toolResult(
  run: () => Promise<unknown>,
): Promise<CallToolResult> {
  try {
    return text(JSON.stringify(await run()));
  } catch (error) {
    if (error instanceof CoreError) return failure(error.message);
    console.error("Unexpected error in a tool call", error);
    return failure(
      "Incidex could not handle this call because of a problem on its side, not with your input. Try again in a minute; if it keeps failing, tell the person you are working with.",
    );
  }
}

function text(value: string): CallToolResult {
  return { content: [{ type: "text", text: value }] };
}

function failure(message: string): CallToolResult {
  return { ...text(message), isError: true };
}
