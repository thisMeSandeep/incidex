// Embeddings through OpenRouter (step 5.3, docs/03-tech-stack.md §6): one call per text, from
// the background worker only. Only this package reads OPENROUTER_API_KEY.
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { APICallError, embed } from "ai";

export const DEFAULT_EMBEDDING_MODEL = "mongodb/voyage-4";

/** Longer than a normal call takes (well under a second), short enough to free the worker. */
const TIMEOUT_MS = 20_000;

/** Turns text into a vector. `model` is stored next to every embedding it makes. */
export interface Embedder {
  readonly model: string;
  embed(text: string): Promise<number[]>;
}

/**
 * A call that failed. `retryable` says whether trying again later can help: a timeout, a rate
 * limit or a server error can; a refused key, no credits or an unknown model cannot. The
 * message never holds the text that was sent.
 */
export class EmbeddingFailed extends Error {
  override readonly name = "EmbeddingFailed";
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

interface EmbedderOptions {
  apiKey: string;
  model?: string;
  /** Tests answer with their own responses; nothing else should set it. */
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export function openRouterEmbedder(options: EmbedderOptions): Embedder {
  const model = options.model ?? DEFAULT_EMBEDDING_MODEL;
  const provider = createOpenRouter({
    apiKey: options.apiKey,
    fetch: options.fetch,
  });
  // Only providers that do not keep or train on what they are sent (also set in the account).
  const embeddingModel = provider.textEmbeddingModel(model, {
    provider: { data_collection: "deny" },
  });
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  return {
    model,
    async embed(text) {
      try {
        const { embedding } = await embed({
          model: embeddingModel,
          value: text,
          // The queue retries, with backoff; retries here too would multiply them.
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(timeoutMs),
        });
        return embedding;
      } catch (error) {
        throw explain(error, timeoutMs);
      }
    },
  };
}

/**
 * The embedder from the environment: OPENROUTER_API_KEY (required) and EMBEDDING_MODEL
 * (default mongodb/voyage-4). Undefined without a key. The caller loads .env first. A search
 * passes a shorter timeout than the worker's: someone is waiting.
 */
export function configuredEmbedder(
  options: { timeoutMs?: number } = {},
): Embedder | undefined {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) return undefined;
  const model = process.env.EMBEDDING_MODEL?.trim() || undefined;
  return openRouterEmbedder({ apiKey, model, timeoutMs: options.timeoutMs });
}

const PERMANENT: Record<number, string> = {
  400: "refused the request",
  401: "refused OPENROUTER_API_KEY",
  402: "has no credits left on this key",
  403: "refused OPENROUTER_API_KEY for this model",
  404: "does not know this model (EMBEDDING_MODEL), or no provider allowed by the data policy serves it",
};

/** A short, safe description of a failure, and whether a retry can help. */
function explain(error: unknown, timeoutMs: number): EmbeddingFailed {
  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    const what =
      (status && PERMANENT[status]) ??
      `answered ${status ?? "without a status"}`;
    // Not error.message alone: on some failures it repeats the request.
    return new EmbeddingFailed(
      `OpenRouter ${what} (${status ?? "no status"}): ${providerMessage(error)}`,
      error.isRetryable,
    );
  }
  const name = (error as Error | undefined)?.name;
  if (name === "TimeoutError" || name === "AbortError") {
    return new EmbeddingFailed(
      `OpenRouter did not answer within ${timeoutMs / 1000} s`,
      true,
    );
  }
  // Network errors (no connection, DNS) and malformed answers: worth another try.
  return new EmbeddingFailed(
    `Could not get an embedding from OpenRouter: ${String((error as Error | undefined)?.message ?? error).slice(0, 200)}`,
    true,
  );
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
