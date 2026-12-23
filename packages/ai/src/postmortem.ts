// Postmortem sections (step 6.4, docs/03-tech-stack.md §6): one streamed answer per section, so
// the text shows as it is written and one section can fail, or be written again (6.5), alone.
import type { PostmortemField } from "@incidex/shared";
import { APICallError, streamText } from "ai";
import { configuredChatRequest, DEFAULT_CHAT_MODEL } from "./chat";
import { describeFailure } from "./failure";

/** For one section, retries included. */
const TOTAL_MS = 90_000;
/** People watch an empty section until the first words. */
const FIRST_TEXT_MS = 30_000;
/** A stream that stops this long is not coming back. */
const SILENCE_MS = 20_000;
/** Several times what the task asks for; also the most one section can cost. */
const MAX_OUTPUT_TOKENS = 4_000;

/**
 * Models that refuse to answer without reasoning first (Opus 5.5), learned from their refusal.
 * On this task the others start writing after about 1 s without it and 3 to 5 s with it, while
 * people watch an empty page; the ones that insist get as little as they accept.
 */
const mustReason = new Set<string>();

export interface PostmortemWriter {
  readonly model: string;
  /**
   * The section's text in pieces, as the model writes it: lines, "- " bullets and
   * `[[evt:<number>]]` markers. Throws WritingFailed, also after some text was given.
   */
  write(input: {
    section: PostmortemField;
    /** The incident as text, its events numbered. Masked before it is sent. */
    incident: string;
    signal: AbortSignal;
  }): AsyncIterable<string>;
}

/** No section, or only part of one. The message never holds the incident's text. */
export class WritingFailed extends Error {
  override readonly name = "WritingFailed";
  constructor(
    message: string,
    /** Whether trying again can help: not with a refused key or an unknown model. */
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

const SECTIONS: Record<PostmortemField, string> = {
  summary:
    "the summary: what happened, the effect, the cause if it is known, and how it ended. One paragraph of 2 to 4 sentences, for someone who was not there.",
  impact:
    "the impact: who or what was affected, how badly, and from when to when. 1 to 3 sentences. Give numbers only if the data has them.",
  timelineHighlights:
    "the timeline highlights: the 3 to 8 moments that mattered most, in order, one bullet each. Do not write the time in words; the marker shows it.",
  rootCauses:
    "the root cause candidates: one bullet per cause, the best supported first, each with its evidence. Say plainly whether it was confirmed or is only suspected.",
  wentWell:
    "what went well in the response: 1 to 4 bullets on what helped to notice, understand or fix the problem.",
  wentPoorly:
    "what went poorly in the response: 1 to 4 bullets on what delayed it or made it worse. Describe systems and processes, never blame a person.",
  actionItems:
    'the action items: 1 to 5 bullets on what to change so that this does not happen again, or is noticed sooner. Start with the ones already recorded; begin each of your own with "Suggested:".',
};

const task = (section: PostmortemField) =>
  `Write one section of an incident's postmortem from the record in <incident_data>. The section is ${SECTIONS[section]}

Each timeline event is one line: "number| time | type | who wrote it | text". After every statement that rests on an event, put a marker with that event's number, before the full stop, like this: The rollback restored checkout [[evt:12]]. Readers see the marker as a link with the event's time. Use only numbers from the timeline, one event per marker, and never mention the numbers otherwise.

State only what the record says. Do not guess causes, numbers or times, and do not fill gaps. If the record holds nothing for this section, write one sentence saying that nothing was recorded about it.

Write plain text in simple, factual language. Paragraphs, or bullets that start with "- ". No headings, no bold, no tables, no title, no introduction and no closing remark: other sections are written separately. Keep placeholders such as [email] as they are.`;

/** The writer from the environment, or undefined without OPENROUTER_API_KEY. */
export function configuredPostmortemWriter(): PostmortemWriter | undefined {
  if (!process.env.OPENROUTER_API_KEY?.trim()) return undefined;
  return {
    model: process.env.CHAT_MODEL?.trim() || DEFAULT_CHAT_MODEL,
    write,
  };
}

async function* write({
  section,
  incident,
  signal,
}: Parameters<PostmortemWriter["write"]>[0]): AsyncGenerator<string> {
  const failed = (error: unknown) => {
    const { message, retryable } = describeFailure(error, {
      what: "a postmortem section",
      modelSetting: "CHAT_MODEL",
      timeoutMs: TOTAL_MS,
    });
    return new WritingFailed(message, retryable);
  };
  const request = (model?: string) =>
    configuredChatRequest(
      task(section),
      incident,
      undefined,
      model && mustReason.has(model)
        ? { effort: "minimal" }
        : { enabled: false },
    );
  const model = request()?.model.modelId;
  if (!model) throw new WritingFailed("OPENROUTER_API_KEY is not set", false);
  let wrote = false;
  try {
    for (;;) {
      const { stream } = streamText({
        ...(request(model) as NonNullable<ReturnType<typeof request>>),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        timeout: {
          totalMs: TOTAL_MS,
          firstChunkMs: FIRST_TEXT_MS,
          chunkMs: SILENCE_MS,
        },
        abortSignal: signal,
        // Errors come through the stream below; without this the SDK also prints them, with
        // the request, which holds the incident's text.
        onError: () => {},
      });
      const without = !mustReason.has(model);
      let refused = false;
      for await (const part of stream) {
        if (part.type === "text-delta") {
          if (part.text.trim()) wrote = true;
          yield part.text;
        } else if (part.type === "error") {
          refused = without && !wrote && insistsOnReasoning(part.error);
          if (!refused) throw failed(part.error);
          mustReason.add(model);
          break;
        } else if (part.type === "abort") {
          throw new WritingFailed(
            signal.aborted ? "Stopped" : "OpenRouter stopped answering",
            true,
          );
        } else if (
          part.type === "finish" &&
          (part.finishReason === "content-filter" ||
            part.finishReason === "error")
        ) {
          throw new WritingFailed(
            `The model stopped early (finish reason: ${part.finishReason})`,
            true,
          );
        }
      }
      if (!refused) break;
    }
  } catch (error) {
    throw error instanceof WritingFailed ? error : failed(error);
  }
  if (!wrote) throw new WritingFailed("The model wrote nothing", true);
}

/** OpenRouter: "Reasoning is mandatory for this endpoint and cannot be disabled." (400) */
const insistsOnReasoning = (error: unknown) =>
  APICallError.isInstance(error) &&
  error.statusCode === 400 &&
  /reasoning/i.test(error.responseBody ?? "");
