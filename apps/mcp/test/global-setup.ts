import { migrateTestDb } from "@incidex/core/testing";

export default async function setup() {
  await migrateTestDb();
}
