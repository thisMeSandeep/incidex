import { migrateTestDb } from "@incidex/db/testing";

export default async function setup() {
  await migrateTestDb();
}
