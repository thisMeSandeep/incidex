// Embeddings (step 5.3): after a solution or an incident is saved, a job on the BullMQ queue
// `embeddings` turns its text into a vector, so the save itself stays fast (MCP target under
// 500 ms) and does not depend on OpenRouter. The worker runs in apps/realtime. The queue
// mechanics (BullMQ, retries, schedules) are in @incidex/jobs; this file says what a job does.
//
// What makes it safe to lose or repeat a job:
// - An edit of the text clears the embedding in the same UPDATE (data.clearEmbeddingUnless),
//   so "needs an embedding" is simply "embedding IS NULL, or made by another model".
// - A job stores its vector only if the row still has the text it was made from
//   (compare-and-set), so a slow job never puts an old meaning on new text.
// - A job for a row that already has a current embedding does nothing, so duplicates are free.
// - The worker sweeps every 10 minutes for rows that still need one: saves made while Redis
//   was down, jobs that gave up, rows from before this step, and a new EMBEDDING_MODEL.
import {
  configuredEmbedder,
  type Embedder,
  EmbeddingFailed,
  maskSecrets,
} from "@incidex/ai";
import { EMBEDDING_DIMENSIONS, loadRootEnv } from "@incidex/db";
import {
  type EmbeddingTarget,
  embeddingsQueue,
  emptyQueue,
  PermanentJobError,
  type Producer,
  producer,
  queuePrefix,
  startWorker,
} from "@incidex/jobs";
import { getDb } from "../db";
import { databaseEnv, redisEnv } from "../env";
import { publishSuggestionsChanged } from "../events/service";
import { usableRedis } from "../redis";
import type { IncidentSource, PostmortemSource, SolutionSource } from "./data";
import * as data from "./data";

export type { EmbeddingTarget };

/** How often the worker looks for rows that still need an embedding. */
const SWEEP_EVERY_MS = 10 * 60_000;
/** Rows changed more recently than this have their own job on the way. */
const SWEEP_QUIET_SECONDS = 60;
/** At most this many rows of each kind per sweep; the next sweep takes the rest. */
const SWEEP_LIMIT = 500;

/**
 * How much text is sent. voyage-4 reads up to 32,000 tokens; 16,000 characters stay under that
 * in any script. A solution's beginning (title, tags, symptoms) is what a search matches.
 */
const MAX_CHARS = 16_000;

/** This database's queues (jobs name its rows). */
const prefix = () => queuePrefix(databaseEnv().DATABASE_URL);

/**
 * Asks the worker to embed a row. Call it after the save commits. Never throws and never
 * waits for a Redis that is down (the save is done; the sweep queues the row later).
 */
export async function queueEmbedding(target: EmbeddingTarget): Promise<void> {
  try {
    // The command connection: fails at once while Redis is down instead of queueing.
    const redis = await usableRedis();
    if (!redis) return;
    await producer(embeddingsQueue, redis, prefix()).add(target.kind, target);
  } catch (error) {
    console.error(
      `Could not queue the embedding of ${target.kind} ${target.id} (the worker's sweep will):`,
      error,
    );
  }
}

/** What one job did. */
export type EmbedOutcome =
  | "stored" // the embedding was written
  | "current" // it already had one from this model: nothing to do
  | "changed" // the text changed while the model answered: the edit's job writes it
  | "gone"; // deleted, or not in that workspace

/** Embeds one row now. The worker's job; also called directly by tests. */
export async function embedRow(
  target: EmbeddingTarget,
  embedder: Embedder,
): Promise<EmbedOutcome> {
  const db = getDb();
  const { workspaceId, id } = target;
  if (target.kind === "solution") {
    const row = await data.findSolutionSource(db, workspaceId, id);
    if (!row) return "gone";
    if (row.embeddingModel === embedder.model) return "current";
    const { embeddingModel: _, ...source } = row;
    const vector = await embedText(embedder, solutionText(source));
    const stored = await data.storeSolutionEmbedding(
      db,
      workspaceId,
      id,
      source,
      vector,
      embedder.model,
    );
    return stored ? "stored" : "changed";
  }
  if (target.kind === "postmortem") {
    const row = await data.findPostmortemSource(db, workspaceId, id);
    if (!row) return "gone";
    if (row.embeddingModel === embedder.model) return "current";
    const { embeddingModel: _, ...source } = row;
    const vector = await embedText(embedder, postmortemText(source));
    const stored = await data.storePostmortemEmbedding(
      db,
      workspaceId,
      id,
      source,
      vector,
      embedder.model,
    );
    return stored ? "stored" : "changed";
  }
  const row = await data.findIncidentSource(db, workspaceId, id);
  if (!row) return "gone";
  if (row.embeddingModel === embedder.model) return "current";
  const { embeddingModel: _, ...source } = row;
  const vector = await embedText(embedder, incidentText(source));
  const stored = await data.storeIncidentEmbedding(
    db,
    workspaceId,
    id,
    source,
    vector,
    embedder.model,
  );
  if (!stored) return "changed";
  // Its page can now show similar incidents (5.5): it fetches them again.
  await publishSuggestionsChanged(workspaceId, id);
  return "stored";
}

/** One text, labelled, the way someone would describe the problem and its fix. */
export function solutionText(s: SolutionSource): string {
  return [
    s.title,
    s.tags.length > 0 ? `Tags: ${s.tags.join(", ")}` : "",
    `Symptoms: ${s.symptoms}`,
    s.rootCause ? `Root cause: ${s.rootCause}` : "",
    `Fix: ${s.fix}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function incidentText(i: IncidentSource): string {
  return [i.title, i.description].filter(Boolean).join("\n\n");
}

/** Cut to MAX_CHARS like the others: the summary, impact and causes come first. */
export function postmortemText(p: PostmortemSource): string {
  return `${p.title}\n\n${p.text}`;
}

/** Masks secrets, cuts to MAX_CHARS, embeds, and checks the size fits the column. */
async function embedText(embedder: Embedder, text: string): Promise<number[]> {
  const vector = await embedder.embed(maskSecrets(text).slice(0, MAX_CHARS));
  if (vector.length !== EMBEDDING_DIMENSIONS) {
    throw new EmbeddingFailed(
      `${embedder.model} returned ${vector.length} numbers, but the embedding columns hold ${EMBEDDING_DIMENSIONS}: a model of another size needs a migration (packages/db/src/schema.ts, EMBEDDING_DIMENSIONS).`,
      false,
    );
  }
  return vector;
}

/** Queues every row that needs an embedding from `model`. Returns how many. */
export async function queueMissingEmbeddings(
  queue: Producer<EmbeddingTarget>,
  model: string,
): Promise<number> {
  const rows = await data.findMissing(
    getDb(),
    model,
    SWEEP_QUIET_SECONDS,
    SWEEP_LIMIT,
  );
  await queue.addBulk(
    rows.map((target) => ({ name: target.kind, data: target })),
  );
  return rows.length;
}

export interface EmbeddingWorker {
  readonly model: string;
  close(): Promise<void>;
}

/**
 * Starts the worker (apps/realtime). Undefined when no embedder is configured
 * (OPENROUTER_API_KEY unset): saves still work, and rows are embedded once a worker runs.
 * Does not wait for Redis: jobs start when it is reachable.
 */
export function startEmbeddingWorker(
  options: { embedder?: Embedder; sweepEveryMs?: number } = {},
): EmbeddingWorker | undefined {
  loadRootEnv();
  const embedder = options.embedder ?? configuredEmbedder();
  if (!embedder) return undefined;

  const worker = startWorker(embeddingsQueue, {
    redisUrl: redisEnv().REDIS_URL,
    prefix: prefix(),
    label: "Embeddings worker",
    // Each job mostly waits for OpenRouter.
    concurrency: 4,
    async run(job) {
      try {
        return await embedRow(job.data, embedder);
      } catch (error) {
        // A refused key or an unknown model fails the same way every time: no retries.
        if (error instanceof EmbeddingFailed && !error.retryable) {
          throw new PermanentJobError(error.message);
        }
        throw error;
      }
    },
    // Also once at start: rows saved before this step, or while no worker ran.
    schedules: [
      {
        name: "sweep",
        everyMs: options.sweepEveryMs ?? SWEEP_EVERY_MS,
        async run({ queue }) {
          const queued = await queueMissingEmbeddings(queue, embedder.model);
          if (queued > 0) {
            console.error(`Embeddings sweep: queued ${queued} row(s).`);
          }
          return queued;
        },
      },
    ],
  });
  return { model: embedder.model, close: () => worker.close() };
}

/** Removes every job of this database's queue (tests start from an empty one). */
export function emptyEmbeddingQueue(): Promise<void> {
  return emptyQueue(embeddingsQueue, redisEnv().REDIS_URL, prefix());
}
