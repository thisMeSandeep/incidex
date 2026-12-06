// Embedding what someone searches for (step 5.4), while they wait: one call per search, from
// the web app or the MCP server. Never fails the search: without a key, or when OpenRouter
// is slow or down, the search runs on keywords alone and says so.
import { configuredEmbedder, type Embedder, maskSecrets } from "@incidex/ai";
import { EMBEDDING_DIMENSIONS, loadRootEnv } from "@incidex/db";

/** Someone is waiting: no retry, and much shorter than the worker's 20 s. */
const QUERY_TIMEOUT_MS = 3_000;
/** Like the worker (a whole incident's text, for similar incidents). */
const MAX_CHARS = 16_000;

/** Whether search by meaning took part, and if not, why. */
export type MeaningStatus = "used" | "off" | "unavailable";

export type QueryVector =
  | { status: "used"; vector: number[]; model: string }
  | { status: "off" | "unavailable" };

// undefined: not looked up yet; null: no key in this process.
let configured: Embedder | null | undefined;
let forTests: Embedder | null | undefined;

/** Tests replace the model (or turn it off with null); undefined puts the real one back. */
export function setQueryEmbedderForTests(
  embedder: Embedder | null | undefined,
) {
  forTests = embedder;
}

function embedder(): Embedder | null {
  if (forTests !== undefined) return forTests;
  if (configured === undefined) {
    loadRootEnv();
    configured = configuredEmbedder({ timeoutMs: QUERY_TIMEOUT_MS }) ?? null;
  }
  return configured;
}

/** The model searches embed with, if any: a stored embedding from it can be used as is. */
export function queryModel(): string | undefined {
  return embedder()?.model;
}

/** The text as a vector, masked and cut like the worker's. */
export async function embedQuery(text: string): Promise<QueryVector> {
  const model = embedder();
  if (!model) return { status: "off" };
  try {
    const vector = await model.embed(maskSecrets(text).slice(0, MAX_CHARS));
    if (vector.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(
        `${model.model} returned ${vector.length} numbers, not ${EMBEDDING_DIMENSIONS}`,
      );
    }
    return { status: "used", vector, model: model.model };
  } catch (error) {
    // The message never holds the text (EmbeddingFailed); the search goes on without it.
    console.error(
      `Search by meaning unavailable for one search: ${(error as Error).message}`,
    );
    return { status: "unavailable" };
  }
}
