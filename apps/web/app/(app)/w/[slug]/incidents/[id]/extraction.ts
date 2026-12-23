"use client";

// Asking the server to read events from pasted text (step 6.2), apart from the component so it
// can be tested without a browser. Never throws.
import {
  extractTimelineSchema,
  firstFieldErrors,
  type TimelineProposal,
} from "@incidex/shared";

export type ExtractionResult =
  | { kind: "proposals"; proposals: TimelineProposal[] }
  | { kind: "failed"; message: string }
  | { kind: "cancelled" };

/** A little longer than the server's own deadline (90 s), so its message arrives first. */
const TIMEOUT_MS = 100_000;

const failed = (message: string): ExtractionResult => ({
  kind: "failed",
  message,
});

export async function requestExtraction(
  url: string,
  input: { incidentId: string; text: string; timeZone: string },
  cancel: AbortSignal,
): Promise<ExtractionResult> {
  // The server's own check, made here first: a text that is too long is not sent at all.
  const parsed = extractTimelineSchema.safeParse(input);
  if (!parsed.success) {
    return failed(Object.values(firstFieldErrors(parsed.error)).join(" "));
  }
  let response: Response;
  let body: { proposals?: TimelineProposal[]; error?: string };
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: input.text, timeZone: input.timeZone }),
      signal: AbortSignal.any([cancel, AbortSignal.timeout(TIMEOUT_MS)]),
    });
    // A proxy's error page is not JSON.
    body = await response.json().catch(() => ({}));
  } catch (error) {
    if (cancel.aborted) return { kind: "cancelled" };
    return failed(
      (error as Error).name === "TimeoutError"
        ? "Incidex did not answer in time. Your text is still here: try again."
        : "This needs a connection to Incidex. Your text is still here: try again when you are back online.",
    );
  }
  if (cancel.aborted) return { kind: "cancelled" };
  if (response.ok && body.proposals) {
    return { kind: "proposals", proposals: body.proposals };
  }
  return failed(
    body.error ??
      "Something went wrong on the server. Your text is still here: try again.",
  );
}
