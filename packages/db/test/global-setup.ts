import { migrateTestDb } from "../src/testing";

// Runs once before all test files.
export default async function setup() {
  await migrateTestDb();
}
