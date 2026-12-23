// Running jobs: one worker per queue, on its own connection, with scheduled jobs (like a
// sweep), payload checks, failures logged once per attempt, and a bounded stop.
import { DelayedError, type Job, UnrecoverableError, Worker } from "bullmq";
import { Redis } from "ioredis";
import { openQueue, type Producer, producer } from "./producer";
import type { QueueDefinition } from "./queues";

/** A failure no retry can fix (a refused key, an unknown model): the job is not retried. */
export class PermanentJobError extends Error {
  override readonly name = "PermanentJobError";
}

/**
 * Thrown by a job that stopped because the process is stopping: it goes back to the queue and
 * runs again, here after the restart or on another worker. Not counted as a failed attempt.
 */
export class RequeueJob extends Error {
  override readonly name = "RequeueJob";
}

/** A job the worker queues for itself, every `everyMs` and once at start. */
export interface Schedule<T> {
  name: string;
  everyMs: number;
  run(context: { queue: Producer<T> }): Promise<unknown>;
}

export interface WorkerOptions<T> {
  redisUrl: string;
  prefix: string;
  /** Starts every log line: "Embeddings worker". */
  label: string;
  run(job: { name: string; data: T }): Promise<unknown>;
  schedules?: Schedule<T>[];
  /** How many jobs run at once (default 1). */
  concurrency?: number;
  /** How long close() waits for running jobs before dropping them (default 5 s). */
  closeWaitMs?: number;
}

export interface RunningWorker {
  close(): Promise<void>;
}

/** Starts a worker. Does not wait for Redis: jobs start when it is reachable. */
export function startWorker<T>(
  definition: QueueDefinition<T>,
  options: WorkerOptions<T>,
): RunningWorker {
  const { label, prefix } = options;
  // Its own connection: a worker blocks on Redis while it waits for jobs, and must wait (not
  // fail) while Redis is down.
  const connection = new Redis(options.redisUrl, {
    maxRetriesPerRequest: null,
    retryStrategy: (times) => Math.min(times * 200, 5_000),
  });
  let down = false;
  connection.on("error", (error) => {
    if (down) return;
    down = true;
    console.error(
      `${label}: Redis is unreachable (${error.message}); jobs wait until it is back.`,
    );
  });
  connection.on("ready", () => {
    if (down) console.error(`${label}: Redis is back.`);
    down = false;
  });

  const queue = openQueue(definition, connection, prefix);
  const own = producer(definition, connection, prefix);
  const schedules = new Map((options.schedules ?? []).map((s) => [s.name, s]));

  async function run(job: Job, token?: string) {
    const schedule = schedules.get(job.name);
    if (schedule) return schedule.run({ queue: own });
    const data = definition.payload.safeParse(job.data);
    // A job this worker cannot read will not read better later.
    if (!data.success) {
      throw new UnrecoverableError(`Not a ${definition.name} job: ${job.name}`);
    }
    try {
      return await options.run({ name: job.name, data: data.data });
    } catch (error) {
      if (error instanceof PermanentJobError) {
        throw new UnrecoverableError(error.message);
      }
      if (error instanceof RequeueJob) {
        await job.moveToDelayed(Date.now() + 500, token);
        throw new DelayedError();
      }
      throw error;
    }
  }

  const worker = new Worker(definition.name, run, {
    connection,
    prefix,
    concurrency: options.concurrency ?? 1,
  });
  worker.on("error", () => {}); // connection errors: logged once above
  worker.on("failed", (job, error) => {
    if (!job || schedules.has(job.name)) {
      console.error(
        `${label}: ${job?.name ?? "a job"} failed: ${error.message}`,
      );
      return;
    }
    const attempts = job.opts.attempts ?? 1;
    const final =
      error instanceof UnrecoverableError || job.attemptsMade >= attempts;
    const what = definition.payload.safeParse(job.data).success
      ? definition.describe(job.name, job.data)
      : `${definition.name} job ${job.id}`;
    console.error(
      `${what} failed (attempt ${job.attemptsMade} of ${attempts}, ${final ? `giving up ${definition.afterGivingUp}` : "will retry"}): ${error.message}`,
    );
  });

  // BullMQ runs an `every` schedule's first job at once.
  for (const schedule of schedules.values()) {
    void queue
      .upsertJobScheduler(
        schedule.name,
        { every: schedule.everyMs },
        {
          name: schedule.name,
          opts: { attempts: 1, removeOnComplete: true, removeOnFail: 100 },
        },
      )
      .catch((error) =>
        console.error(`${label}: could not schedule ${schedule.name}:`, error),
      );
  }

  return {
    async close() {
      // Running jobs get closeWaitMs to finish. Then the connection is dropped instead: the
      // jobs' locks expire and they run again (here after a restart, or on another worker).
      // Not worker.close(true): once close() has started, BullMQ returns that same promise,
      // which still waits for the jobs.
      const closing = worker.close().then(
        () => true,
        () => true,
      );
      let timer: NodeJS.Timeout | undefined;
      const finished = await Promise.race([
        closing,
        new Promise<false>((resolve) => {
          timer = setTimeout(
            () => resolve(false),
            options.closeWaitMs ?? 5_000,
          );
        }),
      ]);
      clearTimeout(timer);
      if (!finished) {
        console.error(
          `${label}: stopped with jobs still running; they run again later.`,
        );
        connection.disconnect();
        return;
      }
      await queue.close();
      await connection.quit().catch(() => connection.disconnect());
    },
  };
}

/** Removes every job and schedule of a queue (tests start from an empty one). */
export async function emptyQueue<T>(
  definition: QueueDefinition<T>,
  redisUrl: string,
  prefix: string,
): Promise<void> {
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const queue = openQueue(definition, connection, prefix);
  try {
    await queue.obliterate({ force: true });
  } finally {
    await queue.close();
    await connection.quit();
  }
}
