import { testDatabaseUrl, truncateAll } from "@incidex/db/testing";
import { beforeAll } from "vitest";
import { getDb } from "../src/db";
import { devOutbox } from "../src/email/mailer";
import { emptyEmbeddingQueue } from "../src/embeddings/service";
import { setTestRealtimeSecret } from "./testing";

// Services read DATABASE_URL when they first need the pool, so pointing it at the *_test
// database here (before any test runs) is enough. testDatabaseUrl() refuses other names.
process.env.DATABASE_URL = testDatabaseUrl();
setTestRealtimeSecret();

// Start each test file with empty tables, an empty outbox and an empty embedding queue.
beforeAll(async () => {
  await truncateAll(getDb());
  await emptyEmbeddingQueue();
  devOutbox.length = 0;
});
