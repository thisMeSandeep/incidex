// Checks that the migrated database enforces the rules in docs/06-data-model.md.
// These test the schema itself; business rules are tested in packages/core.
import { randomUUIDv7 } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../src/client";
import {
  actionItems,
  agents,
  agentTokens,
  findings,
  idempotencyKeys,
  incidents,
  members,
  timelineEvents,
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

describe("authors: a human or an agent (step 2.1)", () => {
  const acmeAgent = randomUUIDv7();
  const betaAgent = randomUUIDv7();

  beforeAll(async () => {
    await db.insert(agents).values([
      {
        id: acmeAgent,
        workspaceId: acme,
        name: "Claude Code",
        createdByUserId: ana,
      },
      {
        id: betaAgent,
        workspaceId: beta,
        name: "Claude Code",
        createdByUserId: bo,
      },
    ]);
  });

  it("accepts an agent author from the same workspace", async () => {
    await db
      .insert(incidents)
      .values(
        newIncident({ createdByUserId: null, createdByAgentId: acmeAgent }),
      );
  });

  it("rejects a row with both authors or with none", async () => {
    expect(
      await violated(
        db
          .insert(incidents)
          .values(newIncident({ createdByAgentId: acmeAgent })),
      ),
    ).toBe("incidents_one_author");
    expect(
      await violated(
        db.insert(incidents).values(newIncident({ createdByUserId: null })),
      ),
    ).toBe("incidents_one_author");
    expect(
      await violated(
        db.insert(actionItems).values({
          workspaceId: acme,
          incidentId,
          title: "x",
          createdByUserId: null,
        }),
      ),
    ).toBe("action_items_one_author");
  });

  it("rejects an agent author from another workspace", async () => {
    expect(
      await violated(
        db
          .insert(incidents)
          .values(
            newIncident({ createdByUserId: null, createdByAgentId: betaAgent }),
          ),
      ),
    ).toBe("incidents_created_by_agent_fkey");
    expect(
      await violated(
        db.insert(actionItems).values({
          workspaceId: acme,
          incidentId,
          title: "x",
          createdByAgentId: betaAgent,
        }),
      ),
    ).toBe("action_items_created_by_agent_fkey");
  });

  it("agent names are unique per workspace, ignoring case, and 1 to 100 characters", async () => {
    const agent = (name: string) => ({
      workspaceId: acme,
      name,
      createdByUserId: ana,
    });
    expect(await violated(db.insert(agents).values(agent("claude code")))).toBe(
      "agents_workspace_name_key",
    );
    // (The same name in another workspace was inserted in beforeAll.)
    expect(await violated(db.insert(agents).values(agent("")))).toBe(
      "agents_name_check",
    );
    expect(
      await violated(db.insert(agents).values(agent("x".repeat(101)))),
    ).toBe("agents_name_check");
  });

  it("an agent with history cannot be deleted on its own", async () => {
    expect(
      await violated(db.delete(agents).where(eq(agents.id, acmeAgent))),
    ).toBe("incidents_created_by_agent_fkey");
  });

  it("deleting a workspace removes its agents and their incidents together", async () => {
    const gamma = randomUUIDv7();
    const gammaAgent = randomUUIDv7();
    await db
      .insert(workspaces)
      .values({ id: gamma, name: "Gamma", slug: "gamma" });
    await db.insert(agents).values({
      id: gammaAgent,
      workspaceId: gamma,
      name: "Bot",
      createdByUserId: ana,
    });
    await db.insert(incidents).values(
      newIncident({
        workspaceId: gamma,
        createdByUserId: null,
        createdByAgentId: gammaAgent,
      }),
    );

    // NO ACTION is checked at the end of the statement, after the cascade removed the
    // incident too; RESTRICT would refuse this delete.
    await db.delete(workspaces).where(eq(workspaces.id, gamma));
    expect(
      await db.select().from(agents).where(eq(agents.workspaceId, gamma)),
    ).toEqual([]);
  });
});

describe("timeline events and findings (step 2.2)", () => {
  const delta = randomUUIDv7();
  const deltaUser = randomUUIDv7();
  const deltaAgent = randomUUIDv7();
  const epsilonAgent = randomUUIDv7();
  const deltaIncident = randomUUIDv7();

  const event = (
    overrides: Partial<typeof timelineEvents.$inferInsert> = {},
  ) => ({
    workspaceId: delta,
    incidentId: deltaIncident,
    occurredAt: new Date(),
    eventType: "action" as const,
    body: "Restarted pods",
    createdByUserId: deltaUser,
    ...overrides,
  });

  beforeAll(async () => {
    const epsilon = randomUUIDv7();
    await db.insert(workspaces).values([
      { id: delta, name: "Delta", slug: "delta" },
      { id: epsilon, name: "Epsilon", slug: "epsilon" },
    ]);
    await db
      .insert(users)
      .values({ id: deltaUser, name: "Dee", email: "dee@test" });
    await db.insert(agents).values([
      {
        id: deltaAgent,
        workspaceId: delta,
        name: "Bot",
        createdByUserId: deltaUser,
      },
      {
        id: epsilonAgent,
        workspaceId: epsilon,
        name: "Bot",
        createdByUserId: deltaUser,
      },
    ]);
    await db.insert(incidents).values(
      newIncident({
        id: deltaIncident,
        workspaceId: delta,
        createdByUserId: deltaUser,
      }),
    );
  });

  it("rejects an event whose workspace differs from its incident's", async () => {
    expect(
      await violated(
        db.insert(timelineEvents).values(event({ workspaceId: acme })),
      ),
    ).toBe("timeline_events_incident_fkey");
  });

  it("rejects an empty body and a body over 5,000 characters", async () => {
    for (const body of ["", "x".repeat(5_001)]) {
      expect(
        await violated(db.insert(timelineEvents).values(event({ body }))),
      ).toBe("timeline_events_body_check");
    }
  });

  it("allows no editor or one, never two", async () => {
    await db.insert(timelineEvents).values(event());
    await db
      .insert(timelineEvents)
      .values(event({ updatedByAgentId: deltaAgent }));
    expect(
      await violated(
        db
          .insert(timelineEvents)
          .values(
            event({ updatedByUserId: deltaUser, updatedByAgentId: deltaAgent }),
          ),
      ),
    ).toBe("timeline_events_one_editor");
  });

  it("rejects an agent author or editor from another workspace", async () => {
    expect(
      await violated(
        db
          .insert(timelineEvents)
          .values(
            event({ createdByUserId: null, createdByAgentId: epsilonAgent }),
          ),
      ),
    ).toBe("timeline_events_created_by_agent_fkey");
    expect(
      await violated(
        db.insert(findings).values({
          workspaceId: delta,
          incidentId: deltaIncident,
          kind: "hypothesis",
          statement: "Pool exhausted",
          confidence: "medium",
          createdByUserId: deltaUser,
          updatedByAgentId: epsilonAgent,
        }),
      ),
    ).toBe("findings_updated_by_agent_fkey");
  });

  it("rejects a confidence outside low, medium, high (the enum)", async () => {
    const insert = db.execute(
      sql`INSERT INTO findings (id, workspace_id, incident_id, kind, statement, confidence, created_by_user_id)
          VALUES (${randomUUIDv7()}, ${delta}, ${deltaIncident}, 'hypothesis', 'x', 'certain', ${deltaUser})`,
    );
    // Drizzle wraps the pg error; Postgres' own message is in `cause`.
    const error = await insert.then(
      () => undefined,
      (e: { cause?: Error }) => e.cause,
    );
    expect(error?.message).toMatch(
      /invalid input value for enum finding_confidence/,
    );
  });

  it("deleting the workspace removes its incidents, events, findings and agents together", async () => {
    await db.insert(findings).values({
      workspaceId: delta,
      incidentId: deltaIncident,
      kind: "root_cause",
      statement: "Pool exhausted",
      confidence: "high",
      createdByAgentId: deltaAgent,
      updatedByAgentId: deltaAgent,
    });
    await db.delete(workspaces).where(eq(workspaces.id, delta));
    expect(
      await db
        .select()
        .from(timelineEvents)
        .where(eq(timelineEvents.workspaceId, delta)),
    ).toEqual([]);
    expect(
      await db.select().from(findings).where(eq(findings.workspaceId, delta)),
    ).toEqual([]);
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

describe("agent_tokens", () => {
  const agentId = randomUUIDv7();
  const hash = () => randomUUIDv7().replaceAll("-", "").repeat(2);
  const token = (overrides: Partial<typeof agentTokens.$inferInsert> = {}) => ({
    workspaceId: acme,
    agentId,
    tokenHash: hash(),
    scope: "read" as const,
    createdByUserId: ana,
    ...overrides,
  });

  beforeAll(async () => {
    await db.insert(agents).values({
      id: agentId,
      workspaceId: acme,
      name: `Token agent ${agentId.slice(-6)}`,
      createdByUserId: ana,
    });
  });

  it("refuses to store anything but a hash, such as the token itself", async () => {
    const tokenHash = `inx_${"A".repeat(43)}`;
    expect(
      await violated(db.insert(agentTokens).values(token({ tokenHash }))),
    ).toBe("agent_tokens_hash_check");
  });

  it("refuses the same hash twice", async () => {
    const tokenHash = hash();
    await db.insert(agentTokens).values(token({ tokenHash }));
    expect(
      await violated(db.insert(agentTokens).values(token({ tokenHash }))),
    ).toBe("agent_tokens_token_hash_unique");
  });

  it("refuses an agent of another workspace", async () => {
    expect(
      await violated(
        db.insert(agentTokens).values(token({ workspaceId: beta })),
      ),
    ).toBe("agent_tokens_agent_fkey");
  });

  it("deleting the agent deletes its tokens", async () => {
    await db.insert(agentTokens).values(token());
    await db.delete(agents).where(eq(agents.id, agentId));
    expect(
      await db
        .select()
        .from(agentTokens)
        .where(eq(agentTokens.agentId, agentId)),
    ).toEqual([]);
  });
});

describe("idempotency_keys", () => {
  const agentId = randomUUIDv7();
  const tokenId = randomUUIDv7();
  const row = (
    overrides: Partial<typeof idempotencyKeys.$inferInsert> = {},
  ) => ({
    workspaceId: acme,
    tokenId,
    key: `key-${randomUUIDv7()}`,
    operation: "createIncident",
    requestHash: "0".repeat(64),
    ...overrides,
  });

  beforeAll(async () => {
    await db.insert(agents).values({
      id: agentId,
      workspaceId: acme,
      name: `Key agent ${agentId.slice(-6)}`,
      createdByUserId: ana,
    });
    await db.insert(agentTokens).values({
      id: tokenId,
      workspaceId: acme,
      agentId,
      tokenHash: "a".repeat(64),
      scope: "read_write",
      createdByUserId: ana,
    });
  });

  it("refuses the same key twice for one token", async () => {
    const key = `key-${randomUUIDv7()}`;
    await db.insert(idempotencyKeys).values(row({ key }));
    expect(
      await violated(db.insert(idempotencyKeys).values(row({ key }))),
    ).toBe("idempotency_keys_pkey");
  });

  it("refuses a token of another workspace", async () => {
    expect(
      await violated(
        db.insert(idempotencyKeys).values(row({ workspaceId: beta })),
      ),
    ).toBe("idempotency_keys_token_fkey");
  });

  it("refuses a key that is too short or too long", async () => {
    for (const key of ["1234567", "x".repeat(201)]) {
      expect(
        await violated(db.insert(idempotencyKeys).values(row({ key }))),
      ).toBe("idempotency_keys_key_check");
    }
  });

  it("deleting the token deletes its keys", async () => {
    await db.insert(idempotencyKeys).values(row());
    await db.delete(agentTokens).where(eq(agentTokens.id, tokenId));
    expect(
      await db
        .select()
        .from(idempotencyKeys)
        .where(eq(idempotencyKeys.tokenId, tokenId)),
    ).toEqual([]);
  });
});
