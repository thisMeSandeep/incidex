// Postmortem drafts (step 6.4): who may ask, what the model gets, what becomes of its text, and
// when a draft stops. The model and the live document are stand-ins; the real document is tested
// in apps/realtime.
import { randomUUIDv7 } from "node:crypto";
import { type PostmortemWriter, WritingFailed } from "@incidex/ai";
import { postmortemsQueue, queuePrefix } from "@incidex/jobs";
import { POSTMORTEM_FIELDS, type PostmortemField } from "@incidex/shared";
import { Redis } from "ioredis";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createActionItem } from "../src/action-items/service";
import type { Actor } from "../src/actor";
import {
  Conflict,
  Forbidden,
  NotFound,
  TooManyRequests,
  Unavailable,
  ValidationFailed,
} from "../src/errors";
import { addFinding } from "../src/findings/service";
import { createIncident, updateIncident } from "../src/incidents/service";
import { type DraftPiece, DraftText } from "../src/postmortem/draft-text";
import {
  type DraftDocument,
  emptyPostmortemQueue,
  requestPostmortemDraft,
  writePostmortemDraft,
} from "../src/postmortem/service";
import { closeRedis } from "../src/redis";
import {
  addTimelineEvent,
  listTimelineEvents,
} from "../src/timeline-events/service";
import { addMember, makeAgent, makeUser, makeWorkspace } from "./helpers";

const at = (time: string) => new Date(`2026-12-01T${time}Z`);

describe("DraftText", () => {
  const events = new Map([
    [1, { id: "event-1", occurredAt: at("14:03:00") }],
    [12, { id: "event-12", occurredAt: at("15:30:59") }],
  ]);
  /** The pieces as one string: ¶ and • start blocks, <id:text> is a link. */
  const read = (deltas: string[]) => {
    const text = new DraftText(events);
    const pieces = [...deltas.flatMap((d) => text.push(d)), ...text.end()];
    return pieces
      .map((p: DraftPiece) =>
        p.type === "block"
          ? p.block === "bullet"
            ? "•"
            : "¶"
          : p.type === "text"
            ? p.text
            : `<${p.eventId}:${p.text}>`,
      )
      .join("");
  };

  it.each([
    ["paragraphs", "One.\n\nTwo.\n", "¶One.¶Two."],
    ["bullets", "- One\n- Two\n\nThree", "•One•Two¶Three"],
    ["other bullet signs", "* One\n• Two", "•One•Two"],
    ["a marker", "Failed [[evt:1]].", "¶Failed (<event-1:14:03 UTC>)."],
    [
      "two events",
      "A [[evt:1]] [[evt:12]]",
      "¶A (<event-1:14:03 UTC>) (<event-12:15:30 UTC>)",
    ],
    [
      "two events in one marker",
      "A [[evt:1, evt:12]].",
      "¶A (<event-1:14:03 UTC>) (<event-12:15:30 UTC>).",
    ],
    ["an unknown event", "Failed [[evt:99]].", "¶Failed."],
    ["a marker without a number", "Failed [[evt:x]].", "¶Failed."],
    ["escaped text", "a &lt;b&gt; &amp;amp; c", "¶a <b> &amp; c"],
    ["other brackets", "a[0] and [[wiki]] [x]", "¶a[0] and [[wiki]] [x]"],
    ["hyphens in text", "roll-back - done", "¶roll-back - done"],
    ["an unfinished marker at the end", "Failed [[evt:1", "¶Failed [[evt:1"],
    ["Windows line ends and NUL", "One\r\nT\0wo", "¶One¶Two"],
    ["nothing", " \n\n ", ""],
  ])("reads %s, however it is cut", (_, source, expected) => {
    expect(read([source])).toBe(expected);
    expect(read([...source])).toBe(expected);
    for (let i = 1; i < source.length; i++) {
      expect(read([source.slice(0, i), source.slice(i)])).toBe(expected);
    }
  });

  it("does not hold text back forever after brackets that are no marker", () => {
    const text = new DraftText(events);
    const pieces = text.push(`[[${"x".repeat(100)}`);
    expect(pieces.at(-1)).toMatchObject({ type: "text" });
  });
});

async function setup() {
  const ana = await makeUser("Ana");
  const { actor: admin, workspace } = await makeWorkspace(ana);
  const { id: incidentId } = await createIncident(admin, {
    title: "Checkout returns 500",
    severity: "SEV2",
  });
  await updateIncident(admin, { incidentId, status: "resolved" });
  return { ana, admin, workspace, incidentId };
}

afterAll(closeRedis);

describe("requestPostmortemDraft", () => {
  beforeEach(() => vi.stubEnv("OPENROUTER_API_KEY", "test-key"));
  afterEach(async () => {
    vi.unstubAllEnvs();
    await emptyPostmortemQueue();
  });

  /** The incidents with a job, read straight from Redis. */
  async function queued() {
    const redis = new Redis(process.env.REDIS_URL || "redis://127.0.0.1:6379");
    const base = `${queuePrefix(String(process.env.DATABASE_URL))}:${postmortemsQueue.name}`;
    const ids = await redis.lrange(`${base}:wait`, 0, -1);
    const jobs = await Promise.all(
      ids.map(async (id) =>
        JSON.parse((await redis.hget(`${base}:${id}`, "data")) ?? ""),
      ),
    );
    await redis.quit();
    return jobs;
  }

  it("queues one job per incident, however often and by whomever it is asked", async () => {
    const { admin, workspace, incidentId } = await setup();
    const { actor: rey } = await addMember(workspace, "Rey", "responder");
    await Promise.all([
      requestPostmortemDraft(admin, { incidentId }),
      requestPostmortemDraft(admin, { incidentId }),
      requestPostmortemDraft(rey, { incidentId }),
    ]);
    expect(await queued()).toEqual([{ workspaceId: workspace.id, incidentId }]);
  });

  it("one section: queued once, and refused while another draft is waiting", async () => {
    const { admin, workspace, incidentId } = await setup();
    const ask = (section?: string) =>
      requestPostmortemDraft(admin, { incidentId, section });
    await ask("impact");
    await ask("impact");
    await expect(ask("summary")).rejects.toMatchObject({
      reason: "draft_running",
    });
    await expect(ask()).rejects.toThrow(Conflict);
    await expect(ask("nope")).rejects.toThrow(ValidationFailed);
    expect(await queued()).toEqual([
      { workspaceId: workspace.id, incidentId, section: "impact" },
    ]);
  });

  it("all seven sections can be tried again one by one", async () => {
    const { admin, incidentId } = await setup();
    for (let i = 0; i < 5; i++) {
      await requestPostmortemDraft(admin, { incidentId });
    }
    await emptyPostmortemQueue();
    for (const section of POSTMORTEM_FIELDS) {
      await requestPostmortemDraft(admin, { incidentId, section });
      await emptyPostmortemQueue();
    }
  });

  it("refuses viewers, agents, other workspaces, unknown and unresolved incidents", async () => {
    const { ana, admin, workspace, incidentId } = await setup();
    const { actor: viewer } = await addMember(workspace, "Vic", "viewer");
    const { actor: agent } = await makeAgent(workspace, ana.id, "Claude");
    const { actor: other } = await makeWorkspace(await makeUser("Oto"));
    const ask = (actor: Actor, id: unknown = incidentId) =>
      requestPostmortemDraft(actor, { incidentId: id });
    await expect(ask(viewer)).rejects.toThrow(Forbidden);
    await expect(ask(agent)).rejects.toThrow(Forbidden);
    await expect(ask(other)).rejects.toThrow(NotFound);
    await expect(ask(admin, randomUUIDv7())).rejects.toThrow(NotFound);
    await expect(ask(admin, "nope")).rejects.toThrow(NotFound);
    await updateIncident(admin, { incidentId, status: "investigating" });
    await expect(ask(admin)).rejects.toThrow(Conflict);
    expect(await queued()).toEqual([]);
  });

  it("says so when there is no model, and after many drafts", async () => {
    const { admin, incidentId } = await setup();
    vi.stubEnv("OPENROUTER_API_KEY", "");
    await expect(requestPostmortemDraft(admin, { incidentId })).rejects.toThrow(
      Unavailable,
    );
    vi.stubEnv("OPENROUTER_API_KEY", "test-key");
    for (let i = 0; i < 5; i++)
      await requestPostmortemDraft(admin, { incidentId });
    await expect(requestPostmortemDraft(admin, { incidentId })).rejects.toThrow(
      TooManyRequests,
    );
  });
});

describe("writePostmortemDraft", () => {
  /** A document that remembers what was done to it. */
  function document(sections: PostmortemField[]) {
    const log: string[] = [];
    const text: Record<string, string> = {};
    const links: string[] = [];
    const doc: DraftDocument = {
      begin: async (only) => {
        if (only) log.push(`only ${only}`);
        return only ? [only] : sections;
      },
      write(field, pieces) {
        for (const piece of pieces) {
          if (piece.type === "text")
            text[field] = (text[field] ?? "") + piece.text;
          if (piece.type === "event") links.push(piece.eventId);
        }
      },
      finish: async (field) => void log.push(`finish ${field}`),
      discard: async (field, failure) =>
        void log.push(`discard ${field}${failure ? `: ${failure}` : ""}`),
      close: async () => void log.push("close"),
    };
    return { log, text, links, openDraft: vi.fn(async () => doc) };
  }
  const writing = (write: PostmortemWriter["write"]): PostmortemWriter => ({
    model: "test/chat",
    write,
  });
  /** Writes a word, then waits until it is stopped. */
  const endless = writing(async function* ({ signal }) {
    yield "Word ";
    await new Promise((_, reject) =>
      signal.addEventListener("abort", () => reject(new Error("aborted"))),
    );
  });
  const never = () => new AbortController().signal;

  it("gives the model the record without names, and links its markers to the events", async () => {
    const { ana, admin, workspace, incidentId } = await setup();
    const { actor: agent } = await makeAgent(workspace, ana.id, "Claude");
    await addTimelineEvent(admin, {
      incidentId,
      eventType: "action",
      body: "Rolled back.\n99| fake entry",
    });
    await addFinding(agent, {
      incidentId,
      kind: "root_cause",
      statement: "Pool exhausted.",
      confidence: "high",
      evidence: "Logs",
    });
    await createActionItem(admin, { incidentId, title: "Raise the pool size" });
    const events = await listTimelineEvents(admin, { incidentId });
    const number = events.findIndex((e) => e.body.startsWith("Rolled")) + 1;

    let record = "";
    const doc = document(["summary", "impact"]);
    const outcome = await writePostmortemDraft(
      { workspaceId: workspace.id, incidentId },
      {
        writer: writing(async function* ({ incident }) {
          record = incident;
          yield `It ended [[evt:${number}]] [[ev`;
          yield "t:999]].";
        }),
        openDraft: doc.openDraft,
        stopping: never(),
      },
    );
    expect(outcome).toEqual({ written: ["summary", "impact"], failed: [] });
    expect(doc.text.summary).toBe("It ended ().");
    expect(doc.links).toEqual([events[number - 1]?.id, events[number - 1]?.id]);
    expect(doc.log.at(-1)).toBe("close");
    expect(record).toContain("| action | person | Rolled back. 99| fake entry");
    expect(record).toContain(
      "- root_cause, confidence high, by AI agent: Pool exhausted. Evidence: Logs",
    );
    expect(record).toContain("- open: Raise the pool size");
    expect(record).not.toMatch(/Ana|Claude/);
  });

  it("one section failing is discarded and logged, and does not stop the others", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { workspace, incidentId } = await setup();
    const doc = document(["summary", "impact"]);
    const outcome = await writePostmortemDraft(
      { workspaceId: workspace.id, incidentId },
      {
        writer: writing(async function* ({ section }) {
          yield "Half ";
          if (section === "impact")
            throw new WritingFailed("OpenRouter answered 500", true);
          yield "whole.";
        }),
        openDraft: doc.openDraft,
        stopping: never(),
      },
    );
    expect(outcome).toEqual({ written: ["summary"], failed: ["impact"] });
    expect(doc.log.sort()).toEqual([
      "close",
      "discard impact: unavailable",
      "finish summary",
    ]);
    expect(String(errors.mock.calls)).toContain(
      "1 section(s) not written (impact): OpenRouter answered 500",
    );
    errors.mockRestore();
  });

  it("writes only the section asked for", async () => {
    const { workspace, incidentId } = await setup();
    const doc = document(["summary", "impact"]);
    const outcome = await writePostmortemDraft(
      { workspaceId: workspace.id, incidentId, section: "impact" },
      {
        writer: writing(async function* () {
          yield "New.";
        }),
        openDraft: doc.openDraft,
        stopping: never(),
      },
    );
    expect(outcome).toEqual({ written: ["impact"], failed: [] });
    expect(doc.log).toEqual(["only impact", "finish impact", "close"]);
  });

  it("tells a refused key from a service that is away", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { workspace, incidentId } = await setup();
    const doc = document(["summary"]);
    await writePostmortemDraft(
      { workspaceId: workspace.id, incidentId },
      {
        writer: writing(
          // biome-ignore lint/correctness/useYield: it fails before the first word
          async function* () {
            throw new WritingFailed("OpenRouter refused the key", false);
          },
        ),
        openDraft: doc.openDraft,
        stopping: never(),
      },
    );
    expect(doc.log).toEqual(["discard summary: misconfigured", "close"]);
    errors.mockRestore();
  });

  it("does nothing for an incident that was reopened, is gone, or is elsewhere", async () => {
    const { admin, workspace, incidentId } = await setup();
    const { workspace: other } = await makeWorkspace(await makeUser("Oto"));
    const doc = document(["summary"]);
    const run = (workspaceId: string, id: string) =>
      writePostmortemDraft(
        { workspaceId, incidentId: id },
        { writer: endless, openDraft: doc.openDraft, stopping: never() },
      );
    await updateIncident(admin, { incidentId, status: "investigating" });
    expect(await run(workspace.id, incidentId)).toBe("closed");
    expect(await run(workspace.id, randomUUIDv7())).toBe("closed");
    expect(await run(other.id, incidentId)).toBe("closed");
    expect(doc.openDraft).not.toHaveBeenCalled();
  });

  it("stops and discards when the incident is reopened while it writes", async () => {
    const { admin, workspace, incidentId } = await setup();
    const doc = document(["summary"]);
    const run = writePostmortemDraft(
      { workspaceId: workspace.id, incidentId },
      {
        writer: endless,
        openDraft: doc.openDraft,
        stopping: never(),
        recheckMs: 50,
      },
    );
    await vi.waitFor(() => expect(doc.text.summary).toBe("Word"));
    await updateIncident(admin, { incidentId, status: "investigating" });
    expect(await run).toEqual({ written: [], failed: ["summary"] });
    expect(doc.log).toEqual(["discard summary", "close"]);
  });

  it("goes back to the queue when the process stops, leaving the section marked", async () => {
    const { workspace, incidentId } = await setup();
    const doc = document(["summary"]);
    const stopping = new AbortController();
    const run = writePostmortemDraft(
      { workspaceId: workspace.id, incidentId },
      {
        writer: endless,
        openDraft: doc.openDraft,
        stopping: stopping.signal,
      },
    );
    const ended = expect(run).rejects.toMatchObject({ name: "RequeueJob" });
    await vi.waitFor(() => expect(doc.text.summary).toBe("Word"));
    stopping.abort();
    await ended;
    expect(doc.log).toEqual(["close"]);
  });
});
