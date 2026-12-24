// Fills the *_test database for the browser tests and prints what they need to know. Run with
// Bun by global-setup.ts: Playwright's own loader does not read our packages' TypeScript.
import { addTimelineEvent, createIncident, inviteMember } from "@incidex/core";
import {
  addMember,
  devOutbox,
  emptyTestDatabase,
  givePassword,
  joinWorkspace,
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
// Dee is in two workspaces, admin of one and viewer of the other; Cleo is in none.
const dee = await makeUser("Dee");
const { workspace: own } = await makeWorkspace(dee);
const { workspace: other } = await makeWorkspace(await makeUser("Eli"));
await joinWorkspace(other, dee, "viewer");
const cleo = await makeUser("Cleo");
for (const user of [ana, bo, dee, cleo]) await givePassword(user.id, password);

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

// The token exists only in the email: the database has its hash.
const invited = "someone@example.test";
await inviteMember(actor, { email: invited, role: "responder" });
const invite = devOutbox.at(-1)?.text.match(/\/invite\/[\w-]+/)?.[0];
if (!invite) throw new Error("No invite link in the email.");
await inviteMember(actor, { email: cleo.email, role: "responder" });

console.log(
  JSON.stringify({
    slug: workspace.slug,
    incidentId: incident.id,
    password,
    ana: ana.email,
    bo: bo.email,
    dee: dee.email,
    cleo: cleo.email,
    deesWorkspaces: [own, other].map(({ slug, name }) => ({ slug, name })),
    invited,
    invite,
  }),
);
process.exit(0); // Open database and Redis connections would keep it running.
