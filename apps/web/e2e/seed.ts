// Fills the *_test database for the browser tests and prints what they need to know. Run with
// Bun by global-setup.ts: Playwright's own loader does not read our packages' TypeScript.
import {
  addFinding,
  addTimelineEvent,
  createActionItem,
  createIncident,
  inviteMember,
  recordAgentActivity,
  suggestPostmortemSection,
  updateIncident,
} from "@incidex/core";
import {
  addMember,
  devOutbox,
  emptyTestDatabase,
  givePassword,
  joinWorkspace,
  makeAgent,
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
const { workspace: own, actor: deeActor } = await makeWorkspace(dee);
const { workspace: other } = await makeWorkspace(await makeUser("Eli"));
await joinWorkspace(other, dee, "viewer");
const cleo = await makeUser("Cleo");
// Fay and Gus work in a busy workspace: many incidents, tasks, and an agent (step U.4).
const fay = await makeUser("Fay");
const { workspace: busy, actor: fayActor } = await makeWorkspace(fay);
const { user: gus, actor: gusActor } = await addMember(
  busy,
  "Gus",
  "responder",
);
for (const user of [ana, bo, dee, cleo, fay, gus])
  await givePassword(user.id, password);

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

// Dee's own workspace is quiet: one incident, and it is resolved.
const { id: solved } = await createIncident(deeActor, {
  title: "Printer on fire",
  severity: "SEV4",
});
await updateIncident(deeActor, { incidentId: solved, status: "resolved" });

const { actor: agent } = await makeAgent(busy, fay.id, "Claude Code");
const HOUR = 3_600_000;
const open = async (
  title: string,
  severity: string,
  hoursAgo: number,
  description = "",
) =>
  (
    await createIncident(fayActor, {
      title,
      severity,
      description,
      startedAt: new Date(Date.now() - hoursAgo * HOUR).toISOString(),
    })
  ).id;
const disk = await open(
  "Disk full on db-replica-2",
  "SEV2",
  5,
  "WAL files are not being archived; replica lag is growing.",
);
await open("Nightly export job fails with ENOSPC", "SEV4", 1);
await open("Avatars load slowly in Asia", "SEV4", 60);
await open("Search misses products added today", "SEV3", 9);
await open(
  `TypeError_in_${"checkout".repeat(20)}`,
  "SEV3",
  30,
  "x".repeat(400),
);
await open("Webhooks arrive twice", "SEV3", 2);
const pool = await open("Checkout API returns 502", "SEV1", 2.2);
await updateIncident(fayActor, {
  incidentId: pool,
  status: "identified",
  commanderId: gus.id,
});
await addTimelineEvent(gusActor, {
  incidentId: pool,
  eventType: "action",
  body: "Rolled the pool size back.",
});
await addFinding(agent, {
  incidentId: pool,
  kind: "root_cause",
  statement: "v2.14 lowered the database pool from 50 to 10 connections.",
  confidence: "high",
});
// Longer than an agent really stays listed, so that it still is when the tests get there.
await recordAgentActivity(agent, pool, { ttlMs: 10 * 60_000 });
const mail = await open("Login emails delayed", "SEV3", 30);
await updateIncident(fayActor, { incidentId: mail, status: "resolved" });
for (const [title, dueDate] of [
  ["Add an alert on email queue length", "2026-01-05"],
  ["Load test the connection pool", "2099-12-28"],
  ["Write down how to fail over", undefined],
  ["Archive the old logs", undefined],
  ["Rotate the mail key", undefined],
  ["Tidy the runbook", undefined],
  ["Thank the night shift", undefined],
] as const) {
  await createActionItem(fayActor, {
    incidentId: mail,
    title,
    dueDate,
    ownerId: fay.id,
  });
}
for (const section of ["summary", "rootCauses"]) {
  await suggestPostmortemSection(agent, {
    incidentId: mail,
    section,
    text: "The mail worker ran with one consumer after the restart.",
  });
}
for (let i = 1; i <= 12; i++) {
  await addTimelineEvent(fayActor, {
    incidentId: disk,
    eventType: "detection",
    body: `Log line ${i}`,
  });
}
await addTimelineEvent(agent, {
  incidentId: disk,
  eventType: "finding",
  body: "The WAL archive command has exited 1 since 09:12.",
});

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
    fay: fay.email,
    gus: gus.email,
    busy: busy.slug,
    deesWorkspaces: [own, other].map(({ slug, name }) => ({ slug, name })),
    invited,
    invite,
  }),
);
process.exit(0); // Open database and Redis connections would keep it running.
