// Fills the *_test database for the browser tests and prints what they need to know. Run with
// Bun by global-setup.ts: Playwright's own loader does not read our packages' TypeScript.
import {
  addFinding,
  addTimelineEvent,
  changeIncidentStatus,
  createActionItem,
  createAgentToken,
  createIncident,
  inviteMember,
  recordAgentActivity,
  recordAgentCall,
  recordSolution,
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
// Hana, Ivo and Jo (a viewer) are on one incident together (step U.5).
const hana = await makeUser("Hana");
const { workspace: shared, actor: hanaActor } = await makeWorkspace(hana);
const { user: ivo } = await addMember(shared, "Ivo", "responder");
const { user: jo } = await addMember(shared, "Jo", "viewer");
// Kim's workspace has a long list: 62 incidents, the newest is number 62.
const kim = await makeUser("Kim");
const { workspace: long, actor: kimActor } = await makeWorkspace(kim);
for (let n = 1; n <= 62; n++) {
  await createIncident(kimActor, {
    title: `Problem number ${n}`,
    severity: n <= 12 ? "SEV1" : "SEV3",
    startedAt: new Date(Date.now() - (63 - n) * 3_600_000).toISOString(),
  });
}
// Lea's workspace has solutions, members and agents with long names (step U.8).
const lea = await makeUser("Lea");
const { workspace: crew, actor: leaActor } = await makeWorkspace(lea);
await addMember(
  crew,
  "Maximiliane Schwarzenberger-Oppenheimer von Hohenstein",
  "responder",
);
const { user: oz } = await addMember(crew, "Oz", "viewer");
for (const user of [ana, bo, dee, cleo, fay, gus, hana, ivo, jo, kim, lea, oz])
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

const together = async (title: string, description = "") =>
  (await createIncident(hanaActor, { title, severity: "SEV2", description }))
    .id;
const worked = await together(
  "Payments time out at checkout",
  `Since 09:40 one in five card payments times out.\n${"The provider says all is well on their side. ".repeat(12)}`,
);
const { actor: helper } = await makeAgent(shared, hana.id, "Claude Code");
await addFinding(helper, {
  incidentId: worked,
  kind: "hypothesis",
  statement: "The connection pool runs out while refunds are processed.",
  confidence: "medium",
  evidence: Array.from(
    { length: 200 },
    (_, i) =>
      `09:4${i % 10} pool exhausted, waiting=${i} ${"x".repeat(i % 90)}`,
  ).join("\n"),
});
for (let i = 1; i <= 25; i++) {
  await addTimelineEvent(hanaActor, {
    incidentId: worked,
    eventType: "detection",
    body: `Alert ${i} fired.`,
  });
}
// An agent's long log, from two days before (step U.6).
await addTimelineEvent(helper, {
  incidentId: worked,
  eventType: "finding",
  occurredAt: new Date(Date.now() - 48 * HOUR).toISOString(),
  body: Array.from({ length: 200 }, (_, i) =>
    i === 149 ? "needle: pool size set to 10" : `pool line ${i + 1}`,
  ).join("\n"),
});
for (const [title, dueDate] of [
  ["Raise the pool limit", "2026-01-05"],
  ["Tell the provider", "2099-12-28"],
] as const) {
  await createActionItem(hanaActor, {
    incidentId: worked,
    title,
    dueDate,
    ownerId: ivo.id,
  });
}
const { id: poolFix } = await recordSolution(hanaActor, {
  title: "Raise the pool size",
  symptoms: "Requests wait for a connection.",
  rootCause: "Too few connections.",
  fix: "Set it back to 50.",
});
await recordSolution(helper, {
  incidentId: worked,
  title: "Send refunds through their own pool",
  symptoms: "Payments time out while refunds run.",
  rootCause: "Refunds hold a connection for the whole call to the provider.",
  fix: "Give refunds a pool of ten connections, apart from checkout.",
  link: "https://example.com/runbooks/pools",
});
// Nothing on it yet, and a title without a place to break.
const fresh = await together(`Error_in_${"checkout".repeat(20)}`);

// Resolved, so their postmortems are open (step U.7): one with events and a suggestion, one bare.
const written = await together(
  "Checkout returns 502 for card payments while the refund batch runs, in Europe and Asia",
);
for (const [eventType, body] of [
  ["detection", "Alert: 502 rate on checkout above 5%."],
  ["action", "Rolled back to v2.13."],
  [
    "communication",
    `Status page updated. ${"We are looking into it. ".repeat(20)}`,
  ],
] as const) {
  await addTimelineEvent(hanaActor, { incidentId: written, eventType, body });
}
const bare = await together("Resolved before anyone wrote a word");
for (const incidentId of [written, bare]) {
  await updateIncident(hanaActor, { incidentId, status: "resolved" });
}
await suggestPostmortemSection(helper, {
  incidentId: written,
  section: "wentWell",
  text: "The rollback took four minutes.\n\n- The alert fired within a minute.\n- One person led.",
});

// An agent asks to resolve two of them (step 7.1); one test decides each.
const asked: string[] = [];
for (const title of [
  "Emails to customers in Japan arrive in the wrong encoding since the template change",
  "Image uploads fail for files over 10 MB",
]) {
  const incidentId = await together(title);
  asked.push(incidentId);
  await changeIncidentStatus(helper, {
    incidentId,
    status: "resolved",
    reason: `The fix is live since 14:10 and no error was logged after that. ${"I ran the failing request again against production and it works. ".repeat(6)}`,
  });
}

const { actor: crewAgent, agent: crewAgentRow } = await makeAgent(
  crew,
  lea.id,
  "Claude Code",
);
await makeAgent(crew, lea.id, "Nightly bot");
await createAgentToken(leaActor, {
  agentId: crewAgentRow.id,
  scope: "read_write",
});
const leas = async (title: string, daysAgo: number) =>
  (
    await createIncident(leaActor, {
      title,
      severity: "SEV2",
      startedAt: new Date(Date.now() - daysAgo * 24 * HOUR).toISOString(),
    })
  ).id;
await leas("Kafka consumers stopped after the upgrade", 400);
for (let i = 1; i <= 30; i++) await leas(`Slow page number ${i}`, 40 - i);
const refunds = await leas(
  "Checkout returns 502 for card payments while the refund batch runs, in Europe and Asia",
  1,
);
const recorded = async (
  title: string,
  more: { tags?: string; fix?: string; symptoms?: string } = {},
) =>
  (
    await recordSolution(leaActor, {
      title,
      symptoms: "Requests are slow.",
      fix: "Restart it.",
      ...more,
    })
  ).id;
for (let i = 1; i <= 26; i++) {
  await recorded(`Warm the cache of page ${i}`, { tags: "cache" });
}
const edited = await recorded("Renew the certificate by hand", {
  tags: "tls, nginx",
  symptoms: "SSL_ERROR_EXPIRED_CERT_ALERT",
  fix: "certbot renew --force-renewal\nsystemctl reload nginx",
});
const removed = await recorded("Clear the print queue");
await recordSolution(crewAgent, {
  incidentId: refunds,
  title:
    "Checkout 502s: the refund batch takes every connection of the pool, so card payments wait until they time out",
  symptoms: `ERROR: remaining connection slots are reserved for non-replication superuser connections\n${"at PoolClient.connect (/srv/checkout/node_modules/pg-pool/index.js:45:11)\n".repeat(12)}`,
  rootCause: "Refunds hold a connection for the whole call to the provider.",
  fix: "Set DB_POOL_SIZE=50 in checkout and give refunds a pool of their own.",
  link: `https://github.com/acme/checkout/pull/4182/files#diff-${"a1b2c3".repeat(12)}`,
  tags: ["postgres", "connection-pool", "checkout", "refunds"],
});

// The token exists only in the email: the database has its hash.
const invited = "someone@example.test";
await inviteMember(actor, { email: invited, role: "responder" });
const invite = devOutbox.at(-1)?.text.match(/\/invite\/[\w-]+/)?.[0];
if (!invite) throw new Error("No invite link in the email.");
await inviteMember(actor, { email: cleo.email, role: "responder" });

// What the agent of the shared workspace called (step 7.2): 60 reads, then a failed write.
const called = { tokenId: helper.id, kind: "tool", durationMs: 14 } as const;
for (let i = 1; i <= 60; i++) {
  await recordAgentCall(helper, {
    ...called,
    name: "get_incident",
    input: { incidentId: worked, part: 1 },
    incidentId: worked,
    outcome: "ok",
  });
}
await recordAgentCall(helper, {
  ...called,
  name: "add_finding",
  input: {
    incidentId: worked,
    kind: "guess",
    statement: `The pool is too small. ${"Seen in the log of every pod. ".repeat(30)}`,
    evidence: "DATABASE_PASSWORD=hunter2hunter2",
  },
  outcome: "error",
  error:
    "kind must be one of hypothesis, root_cause; confidence: must be one of low, medium, high",
});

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
    hana: hana.email,
    ivo: ivo.email,
    jo: jo.email,
    shared: shared.slug,
    kim: kim.email,
    long: long.slug,
    lea: lea.email,
    oz: oz.email,
    crew: crew.slug,
    edited,
    removed,
    worked,
    fresh,
    written,
    bare,
    doomed: await together("Opened twice"),
    poolFix,
    asked,
    deesWorkspaces: [own, other].map(({ slug, name }) => ({ slug, name })),
    invited,
    invite,
  }),
);
process.exit(0); // Open database and Redis connections would keep it running.
