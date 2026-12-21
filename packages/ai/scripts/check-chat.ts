// Manual 6.1 check. Send a synthetic incident and keep provider request bodies out of logs.
import { APICallError, generateText } from "ai";
import { configuredChatRequest } from "../src/chat";

const request = configuredChatRequest(
  "Which service recovered? Reply with the service name.",
  "12:00 UTC: the checkout service recovered. Contact: demo@example.test.",
);

if (!request) {
  console.error("Set OPENROUTER_API_KEY in .env and run the check again.");
  process.exitCode = 1;
} else {
  try {
    const result = await generateText({ ...request, maxOutputTokens: 256 });
    if (!/\bcheckout\b/i.test(result.text)) {
      throw new Error("Unexpected answer");
    }
    console.log(`Chat check passed for ${request.model.modelId}.`);
  } catch (error) {
    const status = APICallError.isInstance(error)
      ? error.statusCode
      : undefined;
    console.error(
      `Chat check failed (${status ?? (error instanceof Error ? error.name : "unknown error")}). Check the connection, key, credits and CHAT_MODEL.`,
    );
    process.exitCode = 1;
  }
}
