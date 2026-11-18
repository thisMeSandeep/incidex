// Checks that the migrated database enforces the rules in docs/06-data-model.md.
// These test the schema itself; business rules are tested in packages/core.
import { randomUUIDv7 } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../src/client";
import {
  actionItems,
  incidents,
  members,
  users,
  workspaces,
} from "../src/schema";
import { testDatabaseUrl } from "../src/testing";

const { db, pool } = createDb(testDatabaseUrl(), { max: 2 });
afterAll(() => pool.end());

/** The name of the constraint a failed query violated. Drizzle wraps the pg error in `cause`. */
async function violated(
  query: PromiseLike<unknown>,
): Promise<string | undefined> {
  try {
    await query;
  } catch (error) {
    const pgError = (error as { cause?: { constraint?: string } }).cause;
    return pgError?.constraint;
  }
  throw new Error("expected the query to fail, but it succeeded");
}

const acme = randomUUIDv7();
const beta = randomUUIDv7();
const ana = randomUUIDv7(); // admin in acme
const bo = randomUUIDv7(); // admin in beta only
const incidentId = randomUUIDv7();

const newIncident = (
  overrides: Partial<typeof incidents.$inferInsert> = {},
) => ({
  workspaceId: acme,
  title: "Disk full on db-1",
  severity: "SEV2" as const,
  createdByUserId: ana,
  startedAt: new Date(Date.now() - 3_600_000),
  ...overrides,
});

beforeAll(async () => {
  await db.insert(workspaces).values([
    { id: acme, name: "Acme", slug: "acme" },
    { id: beta, name: "Beta", slug: "beta" },
  ]);
  await db.insert(users).values([
    { id: ana, name: "Ana", email: "ana@test" },
    { id: bo, name: "Bo", email: "bo@test" },
  ]);
  await db.insert(members).values([
    { workspaceId: acme, userId: ana, role: "admin" },
    { workspaceId: beta, userId: bo, role: "admin" },
  ]);
  await db
    .insert(incidents)
    .values(newIncident({ id: incidentId, commanderId: ana }));
});

describe("workspace isolation", () => {
  it("rejects a commander who is not a member of the incident's workspace", async () => {
    expect(
      await violated(
        db.insert(incidents).values(newIncident({ commanderId: bo })),
      ),
    ).toBe("incidents_commander_fkey");
  });

  it("rejects an action item whose workspace differs from its incident's", async () => {
    const item = {
      workspaceId: beta,
      incidentId,
      title: "x",
      createdByUserId: bo,
    };
    expect(await violated(db.insert(actionItems).values(item))).toBe(
      "action_items_incident_fkey",
    );
  });
});

describe("checks", () => {
  it("rejects an empty title", async () => {
    expect(
      await violated(db.insert(incidents).values(newIncident({ title: "" }))),
    ).toBe("incidents_title_check");
  });

  it("rejects status 'resolved' without resolved_at", async () => {
    const update = db
      .update(incidents)
      .set({ status: "resolved" })
      .where(eq(incidents.id, incidentId));
    expect(await violated(update)).toBe("incidents_resolved_at_matches_status");
  });

  it("rejects a role outside admin, responder, viewer", async () => {
    const update = db
      .update(members)
      .set({ role: "admin,viewer" })
      .where(eq(members.userId, ana));
    expect(await violated(update)).toBe("members_role_check");
  });
});

describe("removing a member", () => {
  it("clears commander and owner but keeps the rows in their workspace", async () => {
    await db.insert(actionItems).values({
      workspaceId: acme,
      incidentId,
      title: "Add a disk alert",
      ownerId: ana,
      createdByUserId: ana,
    });

    await db.delete(members).where(eq(members.userId, ana));

    const [incident] = await db
      .select()
      .from(incidents)
      .where(eq(incidents.id, incidentId));
    const [item] = await db
      .select()
      .from(actionItems)
      .where(eq(actionItems.incidentId, incidentId));
    expect(incident).toMatchObject({ workspaceId: acme, commanderId: null });
    expect(item).toMatchObject({ workspaceId: acme, ownerId: null });
  });
});

describe("search column", () => {
  it("is generated from title and description", async () => {
    const [row] = await db
      .select({ search: incidents.search })
      .from(incidents)
      .where(eq(incidents.id, incidentId));
    expect(row?.search).toContain("'disk'");
  });
});
