import { testDatabaseUrl, truncateAll } from "@incidex/db/testing";
import { beforeAll } from "vitest";
import { getDb } from "../src/db";
import { devOutbox } from "../src/email/mailer";
import { setQueryEmbedderForTests } from "../src/embeddings/query";
import { emptyEmbeddingQueue } from "../src/embeddings/service";
import { setTestRealtimeSecret } from "./testing";

// Services read DATABASE_URL when they first need the pool, so pointing it at the *_test
// database here (before any test runs) is enough. testDatabaseUrl() refuses other names.
process.env.DATABASE_URL = testDatabaseUrl();
// Tests never call OpenRouter, whatever the developer's .env holds (an empty value is kept by
// loadRootEnv). Searches run on keywords alone unless a test sets a model.
process.env.OPENROUTER_API_KEY = "";
setQueryEmbedderForTests(null);
setTestRealtimeSecret();

// Start each test file with empty tables, an empty outbox and an empty embedding queue.
beforeAll(async () => {
  await truncateAll(getDb());
  await emptyEmbeddingQueue();
  devOutbox.length = 0;
});
