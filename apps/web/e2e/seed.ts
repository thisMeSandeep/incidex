// Fills the *_test database for the browser tests and prints what they need to know. Run with
// Bun by global-setup.ts: Playwright's own loader does not read our packages' TypeScript.
import { addTimelineEvent, createIncident } from "@incidex/core";
import {
  addMember,
  emptyTestDatabase,
  givePassword,
  makeUser,
  makeWorkspace,
  migrateTestDb,
  pointAtTestDatabase,
} from "@incidex/core/testing";

pointAtTestDatabase();
await migrateTestDb();
await emptyTestDatabase();

const password = "correct horse battery";
const ana = await makeUser("Ana");
const { workspace, actor } = await makeWorkspace(ana);
const { user: bo } = await addMember(workspace, "Bo", "responder");
for (const user of [ana, bo]) await givePassword(user.id, password);

const incident = await createIncident(actor, {
  title: "Checkout API returns 502",
  severity: "SEV1",
});
for (const body of ["Rolled back to v2.13.", "Restarted the pods."]) {
  await addTimelineEvent(actor, {
    incidentId: incident.id,
    eventType: "action",
    body,
  });
}

console.log(
  JSON.stringify({
    slug: workspace.slug,
    incidentId: incident.id,
    password,
    ana: ana.email,
    bo: bo.email,
  }),
);
process.exit(0); // Open database and Redis connections would keep it running.
