// Timeline extraction (step 6.2, docs/03-tech-stack.md §6): pasted logs or chat in, possible
// timeline events out. The model does only what it is good at, reading. It copies times as they
// are written and points at line numbers; core turns those into instants and quotes, so neither
// time-zone arithmetic nor a quote is ever the model's word.
import { TIMELINE_EVENT_TYPES } from "@incidex/shared";
import {
  generateText,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  Output,
} from "ai";
import { z } from "zod";
import { configuredChatRequest, unescapeIncidentText } from "./chat";
import { describeFailure } from "./failure";

/** Someone is waiting, with a Cancel button. For everything, retries included. */
const DEADLINE_MS = 90_000;
/** About 40 events with room to spare; also the most one answer can cost. */
const MAX_OUTPUT_TOKENS = 12_000;
/** One more try when the answer is not usable (docs/03-tech-stack.md §6). */
const ATTEMPTS = 2;
export const EXTRACTED_EVENTS_MAX = 40;

// Sent to the model as a JSON schema. No limits on numbers or lengths: some providers refuse
// schemas that have them. core checks the values.
const extractedEventSchema = z.object({
  date: z
    .string()
    .nullable()
    .describe(
      "The date written in the pasted text for this event, as YYYY-MM-DD. null if the text has only a clock time, or says today or yesterday. Never fill in the day the incident started.",
    ),
  time: z
    .string()
    .nullable()
    .describe(
      "The clock time as written in the source, as 24-hour HH:MM:SS. Do not convert it to another time zone. null if the source gives none.",
    ),
  utcOffset: z
    .string()
    .nullable()
    .describe(
      'The UTC offset written with the time: "Z" for UTC or GMT, otherwise like "+05:30" or "-08:00". null if none is written. Never guess it.',
    ),
  unixTime: z
    .number()
    .nullable()
    .describe(
      "If the time is written as a Unix timestamp number, that number, copied exactly; then date, time and utcOffset are null. Otherwise null.",
    ),
  eventType: z.enum(TIMELINE_EVENT_TYPES),
  body: z
    .string()
    .describe("What happened, in one or two plain, factual sentences."),
  firstLine: z
    .number()
    .describe("The number of the first line this event comes from."),
  lastLine: z
    .number()
    .describe("The number of the last line this event comes from."),
});
const answerSchema = z.object({ events: z.array(extractedEventSchema) });

/** An event as the model read it. Shape checked, values not: core does that. */
export type ExtractedEvent = z.infer<typeof extractedEventSchema>;

export interface TimelineExtractor {
  extract(input: {
    /** What was pasted, with "\n" line breaks. Masked before it is sent. */
    text: string;
    /** The day the incident started, YYYY-MM-DD: supplies a year when the source has none. */
    startedOn: string;
    /** Aborted when the person cancels or leaves. */
    signal?: AbortSignal;
  }): Promise<ExtractedEvent[]>;
}

/**
 * No events could be extracted. `unavailable`: the model did not answer, try again later;
 * `misconfigured`: key, credits or model, which trying again cannot fix; `unusable`: it
 * answered, but not with events (cut short, refused, not matching the schema); `cancelled`:
 * the caller gave up. The message never holds the pasted text.
 */
export class ExtractionFailed extends Error {
  override readonly name = "ExtractionFailed";
  constructor(
    message: string,
    readonly reason: "unavailable" | "misconfigured" | "unusable" | "cancelled",
  ) {
    super(message);
  }
}

const TASK = `Extract the events that belong on an incident timeline from the pasted logs, chat or alerts in <incident_data>.

The data starts with the day the incident started. Then comes the pasted text, each line as "number| text". Blank lines are left out.

Pick what someone reconstructing the incident needs: when it was noticed, what people or systems did, what was found out, who was told, and when it recovered. Leave out noise, small talk and routine lines. Combine repeated or continued lines about one thing into one event. Return at most ${EXTRACTED_EVENTS_MAX} events, in the order of the text, and an empty list if there are none.

eventType:
- detection: an alert fired, or someone noticed a symptom
- action: someone or something changed the system (deploy, rollback, restart, configuration)
- finding: something was learned about the cause, the impact or the recovery
- communication: someone was told, paged or asked

Copy times as they are written; do not convert, round or invent them. The day the incident started is there for one purpose: when a written date has no year, use the year that puts it closest to that day. When the text gives a clock time and no date, the date is null. A date header applies to the lines under it. State only what the text says. Keep placeholders such as [email] as they are.`;

/** The extractor from the environment, or undefined without OPENROUTER_API_KEY. */
export function configuredTimelineExtractor(): TimelineExtractor | undefined {
  if (!process.env.OPENROUTER_API_KEY?.trim()) return undefined;
  return { extract };
}

const extract: TimelineExtractor["extract"] = async ({
  text,
  startedOn,
  signal,
}) => {
  const request = configuredChatRequest(
    TASK,
    text,
    (masked) => `The incident started on ${startedOn}.\n\n${numbered(masked)}`,
  );
  if (!request) {
    throw new ExtractionFailed(
      "OPENROUTER_API_KEY is not set",
      "misconfigured",
    );
  }
  const deadline = AbortSignal.timeout(DEADLINE_MS);
  let problem = "";
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const { output } = await generateText({
        ...request,
        output: Output.object({ name: "timeline", schema: answerSchema }),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        // One deadline for both attempts, not one each.
        timeout: undefined,
        abortSignal: signal ? AbortSignal.any([signal, deadline]) : deadline,
      });
      return output.events.map((event) => ({
        ...event,
        body: unescapeIncidentText(event.body),
      }));
    } catch (error) {
      if (signal?.aborted) {
        throw new ExtractionFailed("Cancelled", "cancelled");
      }
      const invalid = NoObjectGeneratedError.isInstance(error);
      if (!invalid && !NoOutputGeneratedError.isInstance(error)) {
        const { message, retryable } = describeFailure(error, {
          what: "timeline events",
          modelSetting: "CHAT_MODEL",
          timeoutMs: DEADLINE_MS,
        });
        throw new ExtractionFailed(
          message,
          retryable ? "unavailable" : "misconfigured",
        );
      }
      // Not error.text: it repeats what was pasted.
      problem = `${error.message}${invalid ? ` (finish reason: ${error.finishReason})` : ""}`;
      // Cut off at the token limit: the same request would be cut off again.
      if (invalid && error.finishReason === "length") break;
    }
  }
  throw new ExtractionFailed(
    `The model's answer could not be used: ${problem}`,
    "unusable",
  );
};

/** The lines with their numbers. Masking kept the line breaks, so they fit the original. */
function numbered(masked: string): string {
  return masked
    .split("\n")
    .flatMap((line, i) => (line.trim() ? [`${i + 1}| ${line}`] : []))
    .join("\n");
}
