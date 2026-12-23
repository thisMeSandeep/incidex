// Queueing jobs. The caller gives the connection: core passes its command connection, which
// fails at once while Redis is down (a save must not wait), and the worker its own.
import { Queue } from "bullmq";
import type { Redis } from "ioredis";
import type { QueueDefinition } from "./queues";

export interface Producer<T> {
  /**
   * Throws if the payload is wrong or Redis refuses; the caller decides what that means. Returns
   * the payload of the job that will run: with `oneAtATime`, that may be an earlier one's.
   */
  add(name: string, data: T): Promise<T>;
  addBulk(jobs: { name: string; data: T }[]): Promise<void>;
}

// One BullMQ Queue per connection and queue, made on first use.
const queues = new WeakMap<Redis, Map<string, Queue>>();

export function openQueue<T>(
  definition: QueueDefinition<T>,
  connection: Redis,
  prefix: string,
): Queue {
  let byName = queues.get(connection);
  if (!byName) {
    byName = new Map();
    queues.set(connection, byName);
  }
  const key = `${prefix}:${definition.name}`;
  let queue = byName.get(key);
  if (!queue) {
    queue = new Queue(definition.name, {
      connection,
      prefix,
      defaultJobOptions: definition.jobOptions,
    });
    byName.set(key, queue);
  }
  return queue;
}

export function producer<T>(
  definition: QueueDefinition<T>,
  connection: Redis,
  prefix: string,
): Producer<T> {
  const queue = openQueue(definition, connection, prefix);
  return {
    async add(name, data) {
      const payload = definition.payload.parse(data);
      const { debounce, oneAtATime } = definition;
      if (oneAtATime) {
        // Without a time limit, BullMQ keeps the id until the job completes or fails.
        const { id } = await queue.add(name, payload, {
          deduplication: { id: oneAtATime(payload) },
        });
        // Dropped, it has the id of the job in its way.
        const job = id ? await queue.getJob(id) : undefined;
        return job ? definition.payload.parse(job.data) : payload;
      }
      await queue.add(
        name,
        payload,
        debounce && {
          delay: debounce.ms,
          // BullMQ's debounce: replace a job still waiting (and restart its delay); while one
          // runs, keep the newest and add it when that one finishes.
          deduplication: {
            id: debounce.key(payload),
            replace: true,
            keepLastIfActive: true,
          },
        },
      );
      return payload;
    },
    async addBulk(jobs) {
      if (jobs.length === 0) return;
      await queue.addBulk(
        jobs.map((job) => ({
          name: job.name,
          data: definition.payload.parse(job.data),
        })),
      );
    },
  };
}
