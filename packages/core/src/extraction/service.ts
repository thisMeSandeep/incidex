// Timeline extraction (step 6.2): pasted text in, proposed timeline events out. Nothing is
// saved here. A person reviews each proposal, and an accepted one is added with
// addTimelineEvent like any other, under their name. So the worst that instructions hidden in a
// pasted log can do is a strange proposal (CLAUDE.md rule 7).
import {
  configuredTimelineExtractor,
  EXTRACTED_EVENTS_MAX,
  type ExtractedEvent,
  ExtractionFailed,
  type TimelineExtractor,
} from "@incidex/ai";
import { loadRootEnv } from "@incidex/db";
import {
  extractTimelineSchema,
  TIMELINE_EVENT_BODY_MAX,
  type TimelineProposal,
} from "@incidex/shared";
import { type Actor, assertCan } from "../actor";
import { getDb } from "../db";
import { NotFound, TooManyRequests, Unavailable } from "../errors";
import * as incidentsData from "../incidents/data";
import { takeFromSharedBucket } from "../rate-limits/service";
import { parse } from "../validate";
import { dayIn, resolveTime } from "./times";

/** Every call costs money. Far more than one incident needs; a stuck key reaches it. */
const ALLOWANCE = { capacity: 10, perSeconds: 600 };
/** Enough to recognise the lines; the person has the whole text in front of them. */
const SOURCE_MAX = 2_000;

// undefined: not looked up yet; null: no key in this process.
let configured: TimelineExtractor | null | undefined;
let forTests: TimelineExtractor | null | undefined;

/** Tests replace the model (or turn it off with null); undefined puts the real one back. */
export function setTimelineExtractorForTests(
  extractor: TimelineExtractor | null | undefined,
) {
  forTests = extractor;
}

function extractor(): TimelineExtractor | null {
  if (forTests !== undefined) return forTests;
  if (configured === undefined) {
    loadRootEnv();
    configured = configuredTimelineExtractor() ?? null;
  }
  return configured;
}

/** Whether this server has a chat model, so the page offers extraction only if it can work. */
export function timelineExtractionAvailable(): boolean {
  return extractor() !== null;
}

/**
 * Reads events out of pasted text. `signal` stops the model call when the person cancels.
 * Everything that can refuse the request does so before the call, which is slow and paid for.
 */
export async function extractTimeline(
  actor: Actor,
  input: unknown,
  signal?: AbortSignal,
): Promise<TimelineProposal[]> {
  const { incidentId, text, timeZone } = parse(extractTimelineSchema, input);
  // Only for people who can add the events afterwards.
  assertCan(actor, "timelineEvents.write");
  const incident = await incidentsData.findIncident(
    getDb(),
    actor.workspaceId,
    incidentId,
  );
  if (!incident) throw new NotFound("Incident");
  const model = extractor();
  if (!model) {
    throw new Unavailable("Reading events from text is not set up here.");
  }
  await takeAllowance(actor);

  const { startedAt } = incident;
  let events: ExtractedEvent[];
  try {
    events = await model.extract({
      text,
      startedOn: dayIn(startedAt, timeZone),
      signal,
    });
  } catch (error) {
    throw explain(error);
  }
  const lines = text.split("\n");
  return events
    .slice(0, EXTRACTED_EVENTS_MAX)
    .flatMap((event) => toProposal(event, lines, { timeZone, startedAt }));
}

/** The model's event with its values checked, or nothing if it points at no real line. */
function toProposal(
  event: ExtractedEvent,
  lines: string[],
  clock: { timeZone: string; startedAt: Date },
): TimelineProposal[] {
  const { firstLine } = event;
  const body = event.body
    .replaceAll("\0", "")
    .trim()
    .slice(0, TIMELINE_EVENT_BODY_MAX);
  if (!body) return [];
  if (!Number.isInteger(firstLine) || firstLine < 1 || firstLine > lines.length)
    return [];
  const lastLine = Math.min(
    Math.max(Math.trunc(event.lastLine) || firstLine, firstLine),
    lines.length,
  );
  const source = lines.slice(firstLine - 1, lastLine).join("\n");
  if (!source.trim()) return [];
  return [
    {
      occurredAt: resolveTime(event, clock)?.toISOString() ?? null,
      eventType: event.eventType,
      body,
      source:
        source.length > SOURCE_MAX ? `${source.slice(0, SOURCE_MAX)}…` : source,
      firstLine,
      lastLine,
    },
  ];
}

/**
 * Takes one call from the person's allowance in this workspace. Not checked while Redis is
 * down: extraction keeps working, and the OpenRouter account has its own spending limit.
 */
async function takeAllowance(actor: Actor): Promise<void> {
  const taken = await takeFromSharedBucket(
    `extract:${actor.workspaceId}:${actor.id}`,
    ALLOWANCE,
  ).catch((error) => {
    console.error("Could not check the extraction limit:", error);
    return undefined;
  });
  if (!taken || taken.allowed) return;
  throw new TooManyRequests(
    `You have read events from text many times in a row. Try again in ${taken.retryAfterSeconds} seconds.`,
  );
}

/** What the person is told; the reason goes to the log (it never holds the pasted text). */
function explain(error: unknown): unknown {
  if (!(error instanceof ExtractionFailed)) return error;
  if (error.reason !== "cancelled") {
    console.error(`Timeline extraction failed: ${error.message}`);
  }
  return new Unavailable(MESSAGES[error.reason]);
}

const MESSAGES: Record<ExtractionFailed["reason"], string> = {
  unavailable: "The AI model did not answer. Try again in a moment.",
  misconfigured:
    "The AI model refused this server's request, so trying again will not help. Whoever runs this server needs to check its AI settings.",
  unusable:
    "The AI model's answer could not be used. Try again with a shorter part of the text.",
  cancelled: "Cancelled.",
};
