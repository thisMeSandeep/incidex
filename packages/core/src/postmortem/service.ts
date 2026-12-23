// Postmortem drafts (step 6.4): someone asks, a job on the BullMQ queue `postmortems` has the
// model write every empty section, and the text streams into the shared document. The worker
// runs in apps/realtime, which holds the live document and passes in how to write to it
// (`openDraft`); this file decides what is written and when to stop.
//
// The model's text is only ever text: links go to this incident's events or are dropped, and
// everything is marked aiGenerated until a person edits or checks it (CLAUDE.md rule 7).
import {
  configuredPostmortemWriter,
  type PostmortemWriter,
  WritingFailed,
} from "@incidex/ai";
import { loadRootEnv } from "@incidex/db";
import {
  emptyQueue,
  type PostmortemTarget,
  postmortemsQueue,
  producer,
  queuePrefix,
  RequeueJob,
  startWorker,
} from "@incidex/jobs";
import {
  type DraftFailure,
  documentName,
  draftPostmortemSchema,
  incidentIdSchema,
  type PostmortemField,
} from "@incidex/shared";
import { listActionItems } from "../action-items/data";
import { type Actor, assertCan } from "../actor";
import { getDb } from "../db";
import { findDocumentStatus } from "../documents/data";
import { databaseEnv, redisEnv } from "../env";
import { Conflict, Forbidden, NotFound, Unavailable } from "../errors";
import { listFindings } from "../findings/data";
import { findIncident } from "../incidents/data";
import { takeAiAllowance } from "../rate-limits/service";
import { usableRedis } from "../redis";
import { listTimelineEvents } from "../timeline-events/data";
import { parse } from "../validate";
import { type DraftPiece, DraftText } from "./draft-text";
import { incidentRecord } from "./record";

export type { DraftPiece } from "./draft-text";

/** Per person and workspace. A draft is seven calls to the model. */
const ALLOWANCE = { capacity: 5, perSeconds: 600 };
/** Counted apart: one call each, and after a failure there can be seven to try again. */
const SECTION_ALLOWANCE = { capacity: 20, perSeconds: 600 };
/** How often a running draft checks that the incident is still resolved. */
const RECHECK_MS = 2_000;

const prefix = () => queuePrefix(databaseEnv().DATABASE_URL);

const statusOf = ({ workspaceId, incidentId }: PostmortemTarget) =>
  findDocumentStatus(getDb(), { workspaceId, incidentId, kind: "postmortem" });

/** Whether this server has a chat model, so the page offers a draft only if it can work. */
export function postmortemDraftAvailable(): boolean {
  loadRootEnv();
  return Boolean(process.env.OPENROUTER_API_KEY?.trim());
}

/**
 * Asks for a draft of the postmortem's empty sections, or of one `section`, whose text it
 * replaces (step 6.5). Returns once the job is queued; the text arrives in the document. One
 * draft of an incident at a time: asking for the same again meanwhile does nothing, asking for
 * another is a Conflict.
 */
export async function requestPostmortemDraft(
  actor: Actor,
  input: unknown,
): Promise<void> {
  if (actor.type === "agent") {
    throw new Forbidden(
      "Agents can't start a postmortem draft. Add timeline events or findings instead.",
    );
  }
  assertCan(actor, "incidents.write");
  const parsed = incidentIdSchema.safeParse(input);
  if (!parsed.success) throw new NotFound("Incident");
  const { section } = parse(draftPostmortemSchema, input);
  const target: PostmortemTarget = {
    workspaceId: actor.workspaceId,
    incidentId: parsed.data.incidentId,
    ...(section && { section }),
  };
  const row = await statusOf(target);
  if (!row) throw new NotFound("Incident");
  if (row.incidentStatus !== "resolved") {
    throw new Conflict(
      "incident_not_resolved",
      "The incident is not resolved. Resolve it to write its postmortem.",
    );
  }
  if (!postmortemDraftAvailable()) {
    throw new Unavailable("Writing drafts with AI is not set up here.");
  }
  const redis = await usableRedis();
  if (!redis) throw new Unavailable(CANNOT_START);
  await takeAiAllowance(
    `${section ? "postmortem-section" : "postmortem"}:${actor.workspaceId}:${actor.id}`,
    section ? SECTION_ALLOWANCE : ALLOWANCE,
    "You have asked for many drafts in a row.",
  );
  let running: PostmortemTarget;
  try {
    running = await producer(postmortemsQueue, redis, prefix()).add(
      "draft",
      target,
    );
  } catch (error) {
    console.error("Could not queue a postmortem draft:", error);
    throw new Unavailable(CANNOT_START);
  }
  if (running.section !== section) {
    throw new Conflict(
      "draft_running",
      "AI is already writing in this postmortem. Try again when it is done.",
    );
  }
}

const CANNOT_START =
  "The draft could not be started. Try again in a minute; you can write in the meantime.";

/** The live document, as the job sees it (apps/realtime/src/draft-document.ts). */
export interface DraftDocument {
  /**
   * Marks every empty section as being written and returns them. A section left unfinished by
   * an interrupted draft is emptied first. Sections with a person's text are left alone.
   * With `only`, that one section, also if it has text: `finish` then replaces the text, and
   * until then it stays as it is.
   */
  begin(only?: PostmortemField): Promise<PostmortemField[]>;
  write(field: PostmortemField, pieces: DraftPiece[]): void;
  finish(field: PostmortemField): Promise<void>;
  /**
   * Removes what the draft wrote in this section, except what a person made theirs. A `failure`
   * is noted in the document, so everyone sees it and can try again.
   */
  discard(field: PostmortemField, failure?: DraftFailure): Promise<void>;
  /** Saves and lets go of the document. Sections neither finished nor discarded stay marked. */
  close(): Promise<void>;
}

export type OpenDraft = (documentName: string) => Promise<DraftDocument>;

export type DraftOutcome =
  /** The incident is gone, or was reopened before the draft began. */
  "closed" | { written: PostmortemField[]; failed: PostmortemField[] };

/** Writes one draft now. The worker's job; also called directly by tests. */
export async function writePostmortemDraft(
  target: PostmortemTarget,
  {
    writer,
    openDraft,
    stopping,
    recheckMs = RECHECK_MS,
  }: {
    writer: PostmortemWriter;
    openDraft: OpenDraft;
    /** Aborted when the process stops: the draft is put back in the queue. */
    stopping: AbortSignal;
    recheckMs?: number;
  },
): Promise<DraftOutcome> {
  const db = getDb();
  const { workspaceId, incidentId } = target;
  const { section: only } = parse(draftPostmortemSchema, target);
  const [incident, events, findings, actionItems] = await Promise.all([
    findIncident(db, workspaceId, incidentId),
    listTimelineEvents(db, workspaceId, incidentId),
    listFindings(db, workspaceId, incidentId),
    listActionItems(db, workspaceId, incidentId),
  ]);
  if (incident?.status !== "resolved") return "closed";
  const record = incidentRecord({ incident, events, findings, actionItems });

  const document = await openDraft(
    documentName({ workspaceId, incidentId, kind: "postmortem" }),
  );
  // Reopened or deleted meanwhile: the postmortem is closed for writing, for this job too. Asked
  // of the database, not an event: a lost event would let it write on.
  const reopened = new AbortController();
  const recheck = setInterval(async () => {
    try {
      const row = await statusOf(target);
      if (row?.incidentStatus !== "resolved") reopened.abort();
    } catch {
      // The database is away: not a reason to stop. The next check asks again.
    }
  }, recheckMs);
  const signal = AbortSignal.any([stopping, reopened.signal]);

  const written: PostmortemField[] = [];
  const failed: PostmortemField[] = [];
  const problems = new Set<string>();
  const writeSection = async (section: PostmortemField) => {
    const text = new DraftText(record.events);
    try {
      const deltas = writer.write({ section, incident: record.text, signal });
      for await (const delta of deltas) {
        signal.throwIfAborted();
        document.write(section, text.push(delta));
      }
      signal.throwIfAborted();
      document.write(section, text.end());
      await document.finish(section);
      written.push(section);
    } catch (error) {
      // Stays marked as unfinished, for the run after the restart.
      if (stopping.aborted) return;
      failed.push(section);
      // Closed for writing: not a failure anyone could try again.
      if (reopened.signal.aborted) return document.discard(section);
      problems.add(
        error instanceof WritingFailed ? error.message : String(error),
      );
      await document.discard(
        section,
        error instanceof WritingFailed && !error.retryable
          ? "misconfigured"
          : "unavailable",
      );
    }
  };
  try {
    // All at once: the sections do not build on each other, and people wait.
    await Promise.all((await document.begin(only)).map(writeSection));
  } finally {
    clearInterval(recheck);
    await document.close();
  }
  if (stopping.aborted) throw new RequeueJob();
  if (problems.size > 0) {
    // Never the text: these messages hold none of it.
    console.error(
      `Postmortem draft of incident ${incidentId}: ${failed.length} section(s) not written (${failed.join(", ")}): ${[...problems].join("; ")}`,
    );
  }
  return { written, failed };
}

export interface PostmortemWorker {
  readonly model: string;
  close(): Promise<void>;
}

/** Starts the worker (apps/realtime). Undefined without OPENROUTER_API_KEY. */
export function startPostmortemWorker(
  openDraft: OpenDraft,
): PostmortemWorker | undefined {
  loadRootEnv();
  const writer = configuredPostmortemWriter();
  if (!writer) return undefined;
  const stopping = new AbortController();
  const worker = startWorker(postmortemsQueue, {
    redisUrl: redisEnv().REDIS_URL,
    prefix: prefix(),
    label: "Postmortem worker",
    // Each draft mostly waits for OpenRouter; a second incident's should not wait for the first.
    concurrency: 3,
    run: (job) =>
      writePostmortemDraft(job.data, {
        writer,
        openDraft,
        stopping: stopping.signal,
      }),
  });
  return {
    model: writer.model,
    close: () => {
      stopping.abort();
      return worker.close();
    },
  };
}

/** Removes every job of this database's queue (tests start from an empty one). */
export function emptyPostmortemQueue(): Promise<void> {
  return emptyQueue(postmortemsQueue, redisEnv().REDIS_URL, prefix());
}
