// Fills the dev database with one workspace, three people, one agent and a few incidents.
// Fixed IDs and ON CONFLICT DO NOTHING make it safe to run more than once.
import { createDb } from "./client";
import { loadRootEnv, requireEnv } from "./env";
import {
  actionItems,
  agents,
  findings,
  incidents,
  members,
  timelineEvents,
  users,
  workspaces,
} from "./schema";

loadRootEnv();
const { db, pool } = createDb(requireEnv("DATABASE_URL"), { max: 1 });

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
const checkout = "019a0000-0000-7000-8000-00000000f001";

const ws = "019a0000-0000-7000-8000-000000000001";
const ana = "019a0000-0000-7000-8000-0000000000a1";
const bo = "019a0000-0000-7000-8000-0000000000b1";
const cy = "019a0000-0000-7000-8000-0000000000c1";
const claude = "019a0000-0000-7000-8000-0000000000d1"; // an agent, not a user

await db.transaction(async (tx) => {
  await tx
    .insert(workspaces)
    .values({ id: ws, name: "Acme", slug: "acme" })
    .onConflictDoNothing();
  await tx
    .insert(users)
    .values([
      { id: ana, name: "Ana Admin", email: "ana@acme.test" },
      { id: bo, name: "Bo Responder", email: "bo@acme.test" },
      { id: cy, name: "Cy Viewer", email: "cy@acme.test" },
    ])
    .onConflictDoNothing();
  await tx
    .insert(members)
    .values([
      { workspaceId: ws, userId: ana, role: "admin" },
      { workspaceId: ws, userId: bo, role: "responder" },
      { workspaceId: ws, userId: cy, role: "viewer" },
    ])
    .onConflictDoNothing();
  // Inserted directly here; from step 3.2 agents are created through core with a token.
  await tx
    .insert(agents)
    .values({
      id: claude,
      workspaceId: ws,
      name: "Claude Code (demo)",
      createdByUserId: ana,
    })
    .onConflictDoNothing();
  await tx
    .insert(incidents)
    .values([
      {
        id: checkout,
        workspaceId: ws,
        title: "Checkout API returns 502 for 20% of requests",
        description:
          "Errors started after the 14:05 deploy. Payment provider looks healthy.",
        severity: "SEV1",
        status: "identified",
        commanderId: ana,
        createdByUserId: bo,
        startedAt: hoursAgo(2),
      },
      {
        id: "019a0000-0000-7000-8000-00000000f002",
        workspaceId: ws,
        title: "Disk full on db-replica-2",
        description:
          "WAL files are not being archived; replica lag is growing.",
        severity: "SEV2",
        status: "investigating",
        createdByUserId: bo,
        startedAt: hoursAgo(5),
      },
      {
        id: "019a0000-0000-7000-8000-00000000f003",
        workspaceId: ws,
        title: "Login emails delayed by 10 minutes",
        severity: "SEV3",
        status: "resolved",
        commanderId: bo,
        createdByUserId: ana,
        startedAt: hoursAgo(30),
        resolvedAt: hoursAgo(28),
      },
      {
        id: "019a0000-0000-7000-8000-00000000f004",
        workspaceId: ws,
        title: "Nightly export job fails with ENOSPC",
        description: "Found by the agent while running the test suite.",
        severity: "SEV4",
        status: "investigating",
        createdByAgentId: claude,
        startedAt: hoursAgo(1),
      },
    ])
    .onConflictDoNothing();
  await tx
    .insert(actionItems)
    .values([
      {
        id: "019a0000-0000-7000-8000-0000000a0001",
        workspaceId: ws,
        incidentId: checkout,
        title: "Roll back the 14:05 deploy",
        ownerId: bo,
        createdByUserId: ana,
        doneAt: hoursAgo(1),
      },
      {
        id: "019a0000-0000-7000-8000-0000000a0002",
        workspaceId: ws,
        incidentId: "019a0000-0000-7000-8000-00000000f003",
        title: "Add an alert on email queue length",
        ownerId: ana,
        dueDate: "2026-12-01",
        createdByUserId: ana,
      },
    ])
    .onConflictDoNothing();
  // The checkout incident's story: a deploy, the alert, an agent's finding a person confirmed.
  await tx
    .insert(timelineEvents)
    .values([
      {
        id: "019a0000-0000-7000-8000-0000000e0001",
        workspaceId: ws,
        incidentId: checkout,
        occurredAt: hoursAgo(2.2),
        eventType: "action",
        body: "Deployed checkout-api v2.14 (connection pool settings changed).",
        createdByUserId: bo,
      },
      {
        id: "019a0000-0000-7000-8000-0000000e0002",
        workspaceId: ws,
        incidentId: checkout,
        occurredAt: hoursAgo(2),
        eventType: "detection",
        body: "Alert: checkout 5xx rate above 5% for 3 minutes.",
        createdByUserId: bo,
      },
      {
        id: "019a0000-0000-7000-8000-0000000e0003",
        workspaceId: ws,
        incidentId: checkout,
        occurredAt: hoursAgo(1.8),
        eventType: "finding",
        body: "checkout-api logs: 'timeout acquiring connection from pool' on every pod.",
        createdByAgentId: claude,
      },
      {
        id: "019a0000-0000-7000-8000-0000000e0004",
        workspaceId: ws,
        incidentId: checkout,
        occurredAt: hoursAgo(1),
        eventType: "action",
        body: "Rolled back to v2.13.",
        createdByUserId: bo,
      },
    ])
    .onConflictDoNothing();
  await tx
    .insert(findings)
    .values([
      {
        id: "019a0000-0000-7000-8000-0000000f0001",
        workspaceId: ws,
        incidentId: checkout,
        kind: "root_cause",
        statement:
          "v2.14 lowered the database pool from 50 to 10 connections; peak traffic exhausts it.",
        confidence: "high",
        evidence:
          "ERROR timeout acquiring connection from pool (size=10, waiting=37)\nConfirmed in the v2.14 diff: DB_POOL_MAX 50 -> 10",
        createdByAgentId: claude,
        // Proposed by the agent as a hypothesis; a person confirmed it as the root cause.
        updatedByUserId: ana,
      },
      {
        id: "019a0000-0000-7000-8000-0000000f0002",
        workspaceId: ws,
        incidentId: checkout,
        kind: "hypothesis",
        statement: "The payment provider is slow.",
        confidence: "low",
        evidence: "Provider status page is green; latency to it is normal.",
        createdByUserId: bo,
      },
    ])
    .onConflictDoNothing();
});

await pool.end();
console.log(
  "Seeded workspace 'acme' with 3 members, 1 agent, 4 incidents, 4 timeline events, 2 findings, 2 action items.",
);
