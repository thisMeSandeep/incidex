// Fills the dev database with one workspace, three people and a few incidents.
// Fixed IDs and ON CONFLICT DO NOTHING make it safe to run more than once.
import { createDb } from "./client";
import { loadRootEnv, requireEnv } from "./env";
import { actionItems, incidents, members, users, workspaces } from "./schema";

loadRootEnv();
const { db, pool } = createDb(requireEnv("DATABASE_URL"), { max: 1 });

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);

const ws = "019a0000-0000-7000-8000-000000000001";
const ana = "019a0000-0000-7000-8000-0000000000a1";
const bo = "019a0000-0000-7000-8000-0000000000b1";
const cy = "019a0000-0000-7000-8000-0000000000c1";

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
  await tx
    .insert(incidents)
    .values([
      {
        id: "019a0000-0000-7000-8000-00000000f001",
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
    ])
    .onConflictDoNothing();
  await tx
    .insert(actionItems)
    .values([
      {
        id: "019a0000-0000-7000-8000-0000000a0001",
        workspaceId: ws,
        incidentId: "019a0000-0000-7000-8000-00000000f001",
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
});

await pool.end();
console.log(
  "Seeded workspace 'acme' with 3 members, 3 incidents, 2 action items.",
);
