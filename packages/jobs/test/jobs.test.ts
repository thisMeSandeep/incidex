// The queue mechanics on real Redis (CLAUDE.md rule 5), with a small queue of their own and a
// prefix no other test or worker uses.
import { randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  emptyQueue,
  PermanentJobError,
  producer,
  type QueueDefinition,
  queuePrefix,
  RequeueJob,
  type RunningWorker,
  startWorker,
} from "../src/index";
import { openQueue } from "../src/producer";

const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6379";
const prefix = `incidex-jobs-test:${randomUUID()}`;
const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });

const testQueue: QueueDefinition<{ n: number }> = {
  name: "numbers",
  payload: z.object({ n: z.number() }),
  jobOptions: {
    attempts: 3,
    backoff: { type: "fixed", delay: 100 },
    removeOnComplete: true,
  },
  describe: (name, data) => `Number ${name} ${data.n}`,
  afterGivingUp: "for good",
};

let workers: RunningWorker[] = [];
afterEach(async () => {
  await Promise.all(workers.map((w) => w.close()));
  workers = [];
  await emptyQueue(testQueue, redisUrl, prefix);
  vi.restoreAllMocks();
});
afterAll(async () => {
  await openQueue(testQueue, connection, prefix).close();
  await connection.quit();
});

function start(
  run: (job: { name: string; data: { n: number } }) => Promise<unknown>,
  extra: Partial<Parameters<typeof startWorker<{ n: number }>>[1]> = {},
) {
  const worker = startWorker(testQueue, {
    redisUrl,
    prefix,
    label: "Test worker",
    run,
    ...extra,
  });
  workers.push(worker);
  return worker;
}

const queue = () => producer(testQueue, connection, prefix);

async function waitFor(check: () => boolean, ms = 3_000) {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

describe("producer and worker", () => {
  it("runs each queued job with its payload; a wrong payload is refused when queued", async () => {
    const seen: string[] = [];
    start(async (job) => seen.push(`${job.name}:${job.data.n}`));
    await queue().add("one", { n: 1 });
    await queue().addBulk([
      { name: "two", data: { n: 2 } },
      { name: "three", data: { n: 3 } },
    ]);
    await waitFor(() => seen.length === 3);
    expect(seen.sort()).toEqual(["one:1", "three:3", "two:2"]);
    await expect(
      queue().add("bad", { n: "1" } as unknown as { n: number }),
    ).rejects.toThrow();
  });

  it("a failed job is retried; a PermanentJobError is not", async () => {
    const errors = quiet();
    const calls = { retried: 0, permanent: 0 };
    start(async (job) => {
      if (job.name === "retried" && ++calls.retried < 3)
        throw new Error("busy");
      if (job.name === "permanent") {
        calls.permanent++;
        throw new PermanentJobError("key refused");
      }
    });
    await queue().add("retried", { n: 1 });
    await queue().add("permanent", { n: 2 });
    await waitFor(() => calls.retried === 3);
    await new Promise((r) => setTimeout(r, 400)); // longer than the backoff
    expect(calls.permanent).toBe(1);
    const lines = errors.mock.calls.map((c) => String(c[0]));
    expect(lines).toContain(
      "Number retried 1 failed (attempt 1 of 3, will retry): busy",
    );
    expect(lines).toContain(
      "Number permanent 2 failed (attempt 1 of 3, giving up for good): key refused",
    );
  });

  it("a job whose payload the worker cannot read is not retried", async () => {
    const errors = quiet();
    const run = vi.fn(async () => {});
    start(run);
    // Queued past the producer's check, as an older version of the code might have.
    await openQueue(testQueue, connection, prefix).add("old", { m: 1 });
    await waitFor(() => errors.mock.calls.length > 0);
    await new Promise((r) => setTimeout(r, 300));
    expect(run).not.toHaveBeenCalled();
    expect(errors.mock.calls).toHaveLength(1);
    expect(String(errors.mock.calls[0]?.[0])).toMatch(
      /^numbers job \d+ failed \(attempt 1 of 3, giving up for good\): Not a numbers job: old/,
    );
  });

  it("a schedule runs at start, and can queue jobs", async () => {
    const seen: number[] = [];
    start(async (job) => seen.push(job.data.n), {
      schedules: [
        {
          name: "sweep",
          everyMs: 60_000,
          run: ({ queue }) => queue.add("found", { n: 7 }),
        },
      ],
    });
    await waitFor(() => seen.length === 1);
    expect(seen).toEqual([7]);
  });

  it("close() waits for a running job only so long", async () => {
    const errors = quiet();
    const worker = start(() => new Promise(() => {}), { closeWaitMs: 200 });
    await queue().add("stuck", { n: 1 });
    await new Promise((r) => setTimeout(r, 200));
    const started = Date.now();
    await worker.close();
    workers = [];
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(String(errors.mock.calls.at(-1)?.[0])).toMatch(
      /stopped with jobs still running/,
    );
  });
});

describe("debounce", () => {
  // Same payload type, its own queue name, every job on one key.
  const debounced: QueueDefinition<{ n: number }> = {
    ...testQueue,
    name: "debounced",
    debounce: { ms: 300, key: () => "same row" },
  };
  afterEach(() => emptyQueue(debounced, redisUrl, prefix));
  afterAll(() => openQueue(debounced, connection, prefix).close());

  it("adds close together run once, with the last payload, after the wait", async () => {
    const ran: number[] = [];
    const queue = producer(debounced, connection, prefix);
    const started = Date.now();
    for (const n of [1, 2, 3]) await queue.add("n", { n });
    workers.push(
      startWorker(debounced, {
        redisUrl,
        prefix,
        label: "Debounced worker",
        run: async (job) => {
          ran.push(job.data.n);
        },
      }),
    );
    await waitFor(() => ran.length > 0);
    expect(Date.now() - started).toBeGreaterThanOrEqual(300);
    await new Promise((r) => setTimeout(r, 500));
    expect(ran).toEqual([3]);
  });

  it("an add while the job runs is kept and runs after it: the last change is not lost", async () => {
    const ran: number[] = [];
    let release = () => {};
    const blocked = new Promise<void>((r) => {
      release = r;
    });
    const queue = producer(debounced, connection, prefix);
    workers.push(
      startWorker(debounced, {
        redisUrl,
        prefix,
        label: "Debounced worker",
        run: async (job) => {
          ran.push(job.data.n);
          if (job.data.n === 1) await blocked;
        },
      }),
    );
    await queue.add("n", { n: 1 });
    await waitFor(() => ran.length === 1);
    // Job 1 is running: these must not be dropped, and only the newest is worth running.
    await queue.add("n", { n: 2 });
    await queue.add("n", { n: 3 });
    release();
    await waitFor(() => ran.length === 2, 3_000);
    await new Promise((r) => setTimeout(r, 500));
    expect(ran).toEqual([1, 3]);
  });
});

describe("one at a time", () => {
  const single: QueueDefinition<{ n: number }> = {
    ...testQueue,
    name: "single",
    oneAtATime: ({ n }) => String(n),
  };
  afterEach(() => emptyQueue(single, redisUrl, prefix));
  afterAll(() => openQueue(single, connection, prefix).close());

  it("drops a job whose key is waiting or running, and takes it again afterwards", async () => {
    const ran: number[] = [];
    let release = () => {};
    const blocked = new Promise<void>((r) => {
      release = r;
    });
    const queue = producer(single, connection, prefix);
    await queue.add("n", { n: 1 });
    await queue.add("n", { n: 1 }); // waiting
    workers.push(
      startWorker(single, {
        redisUrl,
        prefix,
        label: "Single worker",
        run: async (job) => {
          ran.push(job.data.n);
          await blocked;
        },
      }),
    );
    await waitFor(() => ran.length === 1);
    await queue.add("n", { n: 1 }); // running
    release();
    await new Promise((r) => setTimeout(r, 300));
    expect(ran).toEqual([1]);
    await queue.add("n", { n: 1 });
    await waitFor(() => ran.length === 2);
  });
});

describe("one at a time, with different payloads", () => {
  const shared: QueueDefinition<{ n: number }> = {
    ...testQueue,
    name: "shared",
    oneAtATime: () => "the same key",
  };
  afterEach(() => emptyQueue(shared, redisUrl, prefix));
  afterAll(() => openQueue(shared, connection, prefix).close());

  it("says which job will run: this one, or the one in its way", async () => {
    const queue = producer(shared, connection, prefix);
    expect(await queue.add("n", { n: 1 })).toEqual({ n: 1 });
    expect(await queue.add("n", { n: 2 })).toEqual({ n: 1 });
    expect(await queue.add("n", { n: 1 })).toEqual({ n: 1 });
  });
});

describe("RequeueJob", () => {
  it("puts a job back for the next worker when this one stops, without a failure", async () => {
    const errors = quiet();
    let stop = () => {};
    const stopped = new Promise<void>((r) => {
      stop = r;
    });
    let started = false;
    const first = start(async () => {
      started = true;
      await stopped;
      throw new RequeueJob();
    });
    await queue().add("again", { n: 5 });
    await waitFor(() => started);
    const closing = first.close();
    stop();
    await closing;
    workers = [];
    const seen: number[] = [];
    start(async (job) => seen.push(job.data.n));
    await waitFor(() => seen.length === 1, 5_000);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe("queuePrefix", () => {
  it("is the database's name, so each database has its own queues", () => {
    expect(queuePrefix("postgres://u:p@localhost:5432/incidex")).toBe(
      "incidex:incidex",
    );
    expect(queuePrefix("postgres://u:p@localhost:5432/incidex_test")).toBe(
      "incidex:incidex_test",
    );
    expect(() => queuePrefix("postgres://u:p@localhost:5432")).toThrow();
  });

  it("a worker never sees another prefix's jobs", async () => {
    const seen: number[] = [];
    start(async (job) => seen.push(job.data.n));
    const other = `${prefix}:other`;
    await producer(testQueue, connection, other).add("elsewhere", { n: 1 });
    await queue().add("here", { n: 2 });
    await waitFor(() => seen.length === 1);
    await new Promise((r) => setTimeout(r, 200));
    expect(seen).toEqual([2]);
    await openQueue(testQueue, connection, other).obliterate({ force: true });
    await openQueue(testQueue, connection, other).close();
  });
});
