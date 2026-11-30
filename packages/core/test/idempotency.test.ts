import { randomUUIDv7 } from "node:crypto";
import { idempotencyKeys, incidents } from "@incidex/db";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { createActionItem } from "../src/action-items/service";
import type { Actor } from "../src/actor";
import {
  authenticateAgentToken,
  createAgentToken,
  revokeAgentToken,
} from "../src/agents/service";
import { getDb } from "../src/db";
import { Conflict, Forbidden, ValidationFailed } from "../src/errors";
import { addFinding } from "../src/findings/service";
import * as idempotencyData from "../src/idempotency/data";
import type { Idempotency } from "../src/idempotency/service";
import {
  createIncident,
  getIncident,
  updateIncident,
} from "../src/incidents/service";
import {
  addTimelineEvent,
  deleteTimelineEvent,
  listTimelineEvents,
} from "../src/timeline-events/service";
import {
  makeAgent,
  makeUser,
  makeWorkspace,
  stillPendingAfter,
} from "./helpers";

let admin: Actor;
let agent: Actor;
let agentId: string;
let tokenId: string;
let incidentId: string;

beforeAll(async () => {
  const ana = await makeUser("Ana");
  const made = await makeWorkspace(ana);
  admin = made.actor;
  agentId = (await makeAgent(made.workspace, ana.id, "Claude Code")).agent.id;
  const { token } = await newToken("read_write");
  ({ actor: agent, tokenId } = await authenticateAgentToken(token));
  incidentId = (
    await createIncident(admin, { title: "Shared", severity: "SEV2" })
  ).id;
});

afterEach(() => vi.restoreAllMocks());

const newToken = (scope: "read" | "read_write") =>
  createAgentToken(admin, { agentId, scope });

/** A key nothing else uses. */
const newKey = () => `test-key-${randomUUIDv7()}`;
const keyed = (key: string, extra: Partial<Idempotency> = {}) => ({
  tokenId,
  key,
  ...extra,
});

/** Incidents with this title, which each test makes unique. */
const countTitled = async (title: string) =>
  (await getDb().select().from(incidents).where(eq(incidents.title, title)))
    .length;

const keyRows = (key: string) =>
  getDb().select().from(idempotencyKeys).where(eq(idempotencyKeys.key, key));

const newIncident = () => ({
  title: `Incident ${randomUUIDv7()}`,
  severity: "SEV3" as const,
});

describe("a retry with the same key", () => {
  test("creates one incident and returns the same result, marked as a replay", async () => {
    const input = newIncident();
    const key = newKey();
    const onReplay = vi.fn();
    const first = await createIncident(agent, input, keyed(key, { onReplay }));
    expect(onReplay).not.toHaveBeenCalled();
    const again = await createIncident(agent, input, keyed(key, { onReplay }));
    expect(onReplay).toHaveBeenCalledOnce();

    expect(again).toEqual(first);
    expect(again.createdAt).toBeInstanceOf(Date);
    // The very same text, field order included: what the agent is sent.
    expect(JSON.stringify(again)).toBe(JSON.stringify(first));
    expect(await countTitled(input.title)).toBe(1);
  });

  test.each([
    [
      "addTimelineEvent",
      (key: string) =>
        addTimelineEvent(
          agent,
          { incidentId, eventType: "action", body: "Rolled back" },
          keyed(key),
        ),
    ],
    [
      "addFinding",
      (key: string) =>
        addFinding(
          agent,
          {
            incidentId,
            kind: "hypothesis",
            statement: "Pool exhausted",
            confidence: "low",
            evidence: "2026-11-30T14:05:00.000Z", // looks like a date, stays text
          },
          keyed(key),
        ),
    ],
    [
      "createActionItem",
      (key: string) =>
        createActionItem(
          agent,
          { incidentId, title: "Add an alert", dueDate: "2026-12-15" },
          keyed(key),
        ),
    ],
  ])("%s: one row, the same result", async (_, run) => {
    const key = newKey();
    const first = await run(key);
    expect(await run(key)).toEqual(first);
    expect((await run(newKey())).id).not.toBe(first.id);
  });

  test("updateIncident: one status event, and a person's later change is not undone", async () => {
    const { id } = await createIncident(admin, newIncident());
    const key = newKey();
    const identify = () =>
      updateIncident(
        agent,
        { incidentId: id, status: "identified" },
        keyed(key),
      );
    const first = await identify();
    await updateIncident(admin, { incidentId: id, status: "mitigated" });

    expect(await identify()).toEqual(first); // what happened then, not now
    expect((await getIncident(admin, { incidentId: id })).status).toBe(
      "mitigated",
    );
    expect(await listTimelineEvents(admin, { incidentId: id })).toHaveLength(2);
  });

  test("the first result is returned even after a person deleted what it wrote", async () => {
    const key = newKey();
    const input = { incidentId, eventType: "finding", body: "Oops" };
    const first = await addTimelineEvent(agent, input, keyed(key));
    await deleteTimelineEvent(admin, { timelineEventId: first.id });
    expect(await addTimelineEvent(agent, input, keyed(key))).toEqual(first);
    const ids = (await listTimelineEvents(admin, { incidentId })).map(
      (e) => e.id,
    );
    expect(ids).not.toContain(first.id);
  });

  test("input that only differs in spacing is the same call", async () => {
    const input = newIncident();
    const key = newKey();
    const first = await createIncident(agent, input, keyed(key));
    const padded = { ...input, title: `  ${input.title} ` };
    expect(await createIncident(agent, padded, keyed(` ${key} `))).toEqual(
      first,
    );
  });
});

describe("a key used for something else", () => {
  test("another input is a Conflict that says what to do, and writes nothing", async () => {
    const key = newKey();
    await createIncident(agent, newIncident(), keyed(key));
    const other = newIncident();
    const attempt = createIncident(agent, other, keyed(key));
    await expect(attempt).rejects.toThrow(Conflict);
    await expect(attempt).rejects.toThrow(/createIncident.*use a new one/);
    expect(await countTitled(other.title)).toBe(0);
  });

  test("another tool is a Conflict, even with exactly the same input", async () => {
    const key = newKey();
    const { id } = await createIncident(admin, newIncident());
    // Both take these two fields: a task's title, and an incident's new title.
    const input = { incidentId: id, title: "Same words" };
    await createActionItem(agent, input, keyed(key));
    await expect(updateIncident(agent, input, keyed(key))).rejects.toThrow(
      Conflict,
    );
    expect((await getIncident(admin, { incidentId: id })).title).not.toBe(
      "Same words",
    );
  });

  test("another token with the same key is independent", async () => {
    const other = await authenticateAgentToken(
      (await newToken("read_write")).token,
    );
    const input = newIncident();
    const key = newKey();
    const first = await createIncident(agent, input, keyed(key));
    const second = await createIncident(other.actor, input, {
      tokenId: other.tokenId,
      key,
    });
    expect(second.id).not.toBe(first.id);
  });

  test("a day later it is a new action; until then it is a retry", async () => {
    const input = newIncident();
    const key = newKey();
    const age = (interval: string) =>
      getDb()
        .update(idempotencyKeys)
        .set({ createdAt: sql`now() - ${interval}::interval` })
        .where(eq(idempotencyKeys.key, key));
    const first = await createIncident(agent, input, keyed(key));
    await age("23 hours 59 minutes");
    expect((await createIncident(agent, input, keyed(key))).id).toBe(first.id);

    await age("24 hours 1 minute");
    // A different input too: the old key is gone, so there is nothing to clash with.
    const later = newIncident();
    const second = await createIncident(agent, later, keyed(key));
    expect(second.id).not.toBe(first.id);
    expect(await createIncident(agent, later, keyed(key))).toEqual(second);
    expect(await keyRows(key)).toHaveLength(1);
  });
});

describe("all or nothing", () => {
  test("a crash after the write leaves neither the incident nor the key", async () => {
    const input = newIncident();
    const key = newKey();
    vi.spyOn(idempotencyData, "saveResponse").mockRejectedValueOnce(
      new Error("crashed"),
    );
    await expect(createIncident(agent, input, keyed(key))).rejects.toThrow(
      "crashed",
    );
    expect(await countTitled(input.title)).toBe(0);
    expect(await keyRows(key)).toEqual([]);

    await createIncident(agent, input, keyed(key));
    expect(await countTitled(input.title)).toBe(1);
  });

  test("a refused call stores no key, so it can be corrected with the same one", async () => {
    const { id } = await createIncident(admin, newIncident());
    const key = newKey();
    const move = (status: string) =>
      updateIncident(agent, { incidentId: id, status }, keyed(key));
    await expect(move("resolved")).rejects.toThrow(Forbidden);
    expect(await keyRows(key)).toEqual([]);
    expect((await move("mitigated")).status).toBe("mitigated");
  });

  test("a read-only token is refused before anything is stored, and on a replay", async () => {
    const key = newKey();
    const input = newIncident();
    const readOnly: Actor = { ...agent, role: "viewer" };
    await expect(createIncident(readOnly, input, keyed(key))).rejects.toThrow(
      Forbidden,
    );
    expect(await keyRows(key)).toEqual([]);

    await createIncident(agent, input, keyed(key));
    await expect(createIncident(readOnly, input, keyed(key))).rejects.toThrow(
      Forbidden,
    );
  });

  test("a token of another workspace cannot hold the key; nothing is written", async () => {
    const other = await makeWorkspace(await makeUser("Eve"));
    const input = newIncident();
    await expect(
      createIncident(other.actor, input, keyed(newKey())),
    ).rejects.toThrow();
    expect(await countTitled(input.title)).toBe(0);
  });

  test("a key that is too short or too long is refused with its name", async () => {
    for (const key of ["", "1", "       1", "x".repeat(201)]) {
      const attempt = createIncident(agent, newIncident(), keyed(key));
      await expect(attempt).rejects.toThrow(ValidationFailed);
      await expect(attempt).rejects.toThrow(/idempotencyKey must be/);
    }
  });

  test("revoking the token keeps its keys out of anyone else's reach", async () => {
    const { token, id } = await newToken("read_write");
    const { actor } = await authenticateAgentToken(token);
    const key = newKey();
    const input = newIncident();
    const first = await createIncident(actor, input, { tokenId: id, key });
    await revokeAgentToken(admin, { tokenId: id });
    expect((await createIncident(agent, input, keyed(key))).id).not.toBe(
      first.id,
    );
  });
});

describe("the same key at the same moment", () => {
  test("eight simultaneous calls write once and all get that result", async () => {
    const input = newIncident();
    const key = newKey();
    const results = await Promise.all(
      Array.from({ length: 8 }, () => createIncident(agent, input, keyed(key))),
    );
    expect(new Set(results.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(await countTitled(input.title)).toBe(1);
  });

  /** Plays a first call that has taken the key and not finished yet. */
  async function holdKey(key: string) {
    let release!: (how: "commit" | "rollback") => void;
    const released = new Promise<"commit" | "rollback">((resolve) => {
      release = resolve;
    });
    let taken!: () => void;
    const isTaken = new Promise<void>((resolve) => {
      taken = resolve;
    });
    const done = getDb()
      .transaction(async (tx) => {
        await idempotencyData.claimKey(tx, {
          workspaceId: agent.workspaceId,
          tokenId,
          key,
          operation: "createIncident",
          requestHash: "0".repeat(64),
        });
        taken();
        if ((await released) === "rollback") throw new Error("crashed");
      })
      .catch(() => {});
    await isTaken;
    return async (how: "commit" | "rollback") => {
      release(how);
      await done;
    };
  }

  test("the second waits; if the first crashes, the second does the work", async () => {
    const input = newIncident();
    const key = newKey();
    const finish = await holdKey(key);
    const second = createIncident(agent, input, keyed(key));
    expect(await stillPendingAfter(second)).toBe(true);
    await finish("rollback");
    await second;
    expect(await countTitled(input.title)).toBe(1);
  });

  test("the second waits; if the first commits, the second writes nothing", async () => {
    const input = newIncident();
    const key = newKey();
    const finish = await holdKey(key); // another input's hash, so a Conflict
    const second = createIncident(agent, input, keyed(key));
    second.catch(() => {});
    expect(await stillPendingAfter(second)).toBe(true);
    await finish("commit");
    await expect(second).rejects.toThrow(Conflict);
    expect(await countTitled(input.title)).toBe(0);
  });

  test("different keys do not wait for each other", async () => {
    const finish = await holdKey(newKey());
    const other = createIncident(agent, newIncident(), keyed(newKey()));
    expect(await stillPendingAfter(other, 1_000)).toBe(false);
    await finish("rollback");
  });
});

test("people's writes store no keys", async () => {
  const count = async () =>
    (await getDb().select().from(idempotencyKeys)).length;
  const before = await count();
  const input = newIncident();
  await createIncident(admin, input);
  await createIncident(admin, input);
  expect(await countTitled(input.title)).toBe(2);
  expect(await count()).toBe(before);
});
