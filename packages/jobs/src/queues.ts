// The queues: what each job carries and how it is retried. The contract between the code that
// queues a job (core's services, after a save) and the worker that runs it (apps/realtime).
import type { DefaultJobOptions } from "bullmq";
import { z } from "zod";

export interface QueueDefinition<T> {
  name: string;
  /** What a job carries. Checked when it is queued and again before it runs. */
  payload: z.ZodType<T>;
  /** Retries, backoff, and how long finished jobs are kept. */
  jobOptions: DefaultJobOptions;
  /** A job in a log line, like "Embedding of solution <id>". Never its text. */
  describe(name: string, data: T): string;
  /** What happens after the last failed attempt, for the log: "until the next sweep". */
  afterGivingUp: string;
  /**
   * Wait this long after the last `add` for the same key before running (step 5.5). Another
   * add meanwhile replaces the waiting job and starts the wait again; one while the job runs
   * is kept and runs after it, so the last change is never lost. `addBulk` (the sweep) does
   * not wait.
   */
  debounce?: { ms: number; key: (data: T) => string };
}

const embeddingTarget = z.object({
  kind: z.enum(["solution", "incident"]),
  workspaceId: z.uuid(),
  id: z.uuid(),
});
/** The row an embeddings job embeds (step 5.3). */
export type EmbeddingTarget = z.infer<typeof embeddingTarget>;

/**
 * Embeddings (step 5.3). Five tries, 2, 4, 8 and 16 s apart: enough for a rate limit or a
 * short outage; after that the job fails and the worker's sweep tries again later. Finished
 * jobs are kept a while, to look at.
 */
export const embeddingsQueue: QueueDefinition<EmbeddingTarget> = {
  name: "embeddings",
  payload: embeddingTarget,
  jobOptions: {
    attempts: 5,
    backoff: { type: "exponential", delay: 2_000 },
    removeOnComplete: { age: 3_600, count: 1_000 },
    removeOnFail: { age: 7 * 24 * 3_600 },
  },
  describe: (_name, data) => `Embedding of ${data.kind} ${data.id}`,
  afterGivingUp: "until the next sweep",
  // An agent often creates an incident and updates it straight after: embed the last text,
  // once (step 5.5). Short, so similar incidents still show within a few seconds.
  debounce: { ms: 1_500, key: (data) => `${data.kind}:${data.id}` },
};

/**
 * The key prefix for a database's queues. Jobs name rows in one database, so the queues are
 * per database: jobs made by a test run (incidex_test) never reach the dev worker (incidex).
 */
export function queuePrefix(databaseUrl: string): string {
  const name = new URL(databaseUrl).pathname.slice(1);
  if (!name) throw new Error("The database URL names no database.");
  return `incidex:${name}`;
}
