import { afterAll, beforeAll } from "vitest";
import { createDb } from "../src/client";
import { testDatabaseUrl, truncateAll } from "../src/testing";

// Runs inside every test file: start each file with empty tables.
const { db, pool } = createDb(testDatabaseUrl(), { max: 1 });
beforeAll(() => truncateAll(db));
afterAll(() => pool.end());
