// What went wrong with a call to OpenRouter, in words that are safe to log: never the text that
// was sent. Shared by embeddings (step 5.3) and chat (6.2).
import { APICallError, RetryError } from "ai";

const PERMANENT: Record<number, string> = {
  400: "refused the request",
  401: "refused OPENROUTER_API_KEY",
  402: "has no credits left on this key",
  403: "refused OPENROUTER_API_KEY for this model",
};

export function describeFailure(
  failure: unknown,
  {
    what,
    modelSetting,
    timeoutMs,
  }: {
    /** What was asked for: "an embedding". */
    what: string;
    /** The environment variable that names the model. */
    modelSetting: string;
    timeoutMs: number;
  },
): { message: string; retryable: boolean } {
  // After its own retries the SDK wraps the last error.
  const error = RetryError.isInstance(failure) ? failure.lastError : failure;
  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    // It accepted the request, but the answer broke off or made no sense. The SDK calls that not
    // retryable; the next answer is likely fine.
    if (status && status >= 200 && status < 300) {
      return { message: "OpenRouter's answer broke off", retryable: true };
    }
    const answer =
      status === 404
        ? `does not know this model (${modelSetting}), or no provider allowed by the data policy serves it`
        : ((status && PERMANENT[status]) ??
          `answered ${status ?? "without a status"}`);
    // Not error.message alone: on some failures it repeats the request.
    return {
      message: `OpenRouter ${answer} (${status ?? "no status"}): ${providerMessage(error)}`,
      retryable: error.isRetryable,
    };
  }
  const name = (error as Error | undefined)?.name;
  if (name === "TimeoutError" || name === "AbortError") {
    return {
      message: `OpenRouter did not answer within ${timeoutMs / 1000} s`,
      retryable: true,
    };
  }
  // Network errors (no connection, DNS) and malformed answers: worth another try.
  return {
    message: `Could not get ${what} from OpenRouter: ${String((error as Error | undefined)?.message ?? error).slice(0, 200)}`,
    retryable: true,
  };
}

/** The error text OpenRouter sent back, if any, cut short. */
function providerMessage(error: APICallError): string {
  try {
    const body = JSON.parse(error.responseBody ?? "") as {
      error?: { message?: unknown };
    };
    if (typeof body.error?.message === "string") {
      return body.error.message.slice(0, 200);
    }
  } catch {
    // Not JSON.
  }
  return "no details";
}
