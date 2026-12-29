// The audit log (step 7.2): what is kept of a call, that nothing changes it, and who reads it.
import { randomUUIDv7 } from "node:crypto";
import { agents, auditLog, workspaces } from "@incidex/db";
import { eq } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Actor } from "../src/actor";
import * as auditData from "../src/audit/data";
import { safeInput, safeText } from "../src/audit/input";
import {
  type AgentCall,
  listAuditLog,
  recordAgentCall,
} from "../src/audit/service";
import { getDb } from "../src/db";
import { Forbidden, ValidationFailed } from "../src/errors";
import { createIncident, deleteIncident } from "../src/incidents/service";
import { addMember, makeAgent, makeUser, makeWorkspace } from "./helpers";

const tokenId = randomUUIDv7();
const call = (more: Partial<AgentCall> = {}): AgentCall => ({
  tokenId,
  kind: "tool",
  name: "get_incident",
  input: { incidentId: "x" },
  outcome: "ok",
  durationMs: 12.4,
  ...more,
});

async function setup() {
  const ana = await makeUser("Ana");
  const { actor: admin, workspace } = await makeWorkspace(ana);
  const { actor: agent } = await makeAgent(workspace, ana.id, "Claude Code");
  return { ana, admin, workspace, agent };
}

afterEach(() => vi.restoreAllMocks());

describe("what is kept of the input", () => {
  it("no secrets, wherever they are", () => {
    const kept = JSON.stringify(
      safeInput({
        body: "login with password=hunter2hunter2 as ana@acme.test",
        list: ["postgres://app:hunter2@db:5432/x"],
        nested: { api_key: "short", apiKeys: ["a", "b"] },
        inx_abcdefghijklmnopqrstuvwxyz: 1,
      }),
    );
    for (const secret of ["hunter2", "ana@acme", "short", "inx_abc", '"a"']) {
      expect(kept).not.toContain(secret);
    }
    expect(kept).toContain("login with");
  });

  it("a long text is cut, and never through the middle of a secret", () => {
    for (let pad = 3_950; pad < 4_000; pad++) {
      const text = `${"x ".repeat(pad / 2)} ghp_${"a1".repeat(20)} ${"y ".repeat(5_000)}`;
      expect(safeText(text)).not.toMatch(/ghp_/);
    }
    const long = safeText("word ".repeat(4_000));
    expect(long.length).toBeLessThan(2_100);
    expect(long).toMatch(/… \[20000 characters\]$/);
  });

  it("one endless word, deep nesting and long lists stay small and fast", () => {
    const started = performance.now();
    let deep: unknown = "end";
    for (let i = 0; i < 1_000; i++) deep = { deep };
    const kept = safeInput({
      word: "x".repeat(250_000),
      deep,
      list: Array.from({ length: 10_000 }, () => "y".repeat(100)),
    });
    expect(JSON.stringify(kept).length).toBeLessThan(25_000);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("no arguments at all is an empty object", () => {
    expect(safeInput(undefined)).toEqual({});
  });
});

describe("recording", () => {
  it("keeps who, what, and how it ended, also what Postgres would refuse", async () => {
    const { admin, agent } = await setup();
    await recordAgentCall(
      agent,
      call({
        input: { q: "nul \0 half \ud83d" },
        outcome: "error",
        error: "No",
      }),
    );
    expect((await listAuditLog(admin)).items).toMatchObject([
      {
        agentName: "Claude Code",
        kind: "tool",
        name: "get_incident",
        input: { q: "nul  half \ufffd" },
        outcome: "error",
        error: "No",
        durationMs: 12,
      },
    ]);
  });

  it("a failure is logged, not thrown", async () => {
    const { agent } = await setup();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(auditData, "insertEntry").mockRejectedValue(new Error("down"));
    await recordAgentCall(agent, call());
    expect(log).toHaveBeenCalledOnce();
  });

  it("over the limit: once a minute per token", async () => {
    const { admin, agent } = await setup();
    for (let i = 0; i < 5; i++) {
      await recordAgentCall(agent, call({ outcome: "limited" }));
    }
    const other = randomUUIDv7();
    await recordAgentCall(agent, call({ outcome: "limited", tokenId: other }));
    expect((await listAuditLog(admin)).items).toHaveLength(2);
  });

  it("keeps the agent's name of that time, and outlives the incident", async () => {
    const { admin, agent } = await setup();
    const { id: incidentId } = await createIncident(admin, {
      title: "Gone soon",
      severity: "SEV4",
    });
    await recordAgentCall(agent, call({ incidentId }));
    const [before] = (await listAuditLog(admin)).items;
    expect(before?.incidentTitle).toBe("Gone soon");
    await deleteIncident(admin, { incidentId });
    await getDb()
      .update(agents)
      .set({ name: "Renamed" })
      .where(eq(agents.id, agent.id));
    const [after] = (await listAuditLog(admin)).items;
    expect(after).toMatchObject({
      agentName: "Claude Code",
      incidentId,
      incidentTitle: null,
    });
  });
});

describe("append-only", () => {
  it("the database refuses to change or delete an entry", async () => {
    const { admin, workspace, agent } = await setup();
    await recordAgentCall(agent, call());
    const mine = eq(auditLog.workspaceId, workspace.id);
    const refusal = { cause: { message: "audit_log is append-only" } };
    await expect(
      getDb().update(auditLog).set({ outcome: "error" }).where(mine),
    ).rejects.toMatchObject(refusal);
    await expect(getDb().delete(auditLog).where(mine)).rejects.toMatchObject(
      refusal,
    );
    expect((await listAuditLog(admin)).items).toMatchObject([
      { outcome: "ok" },
    ]);
  });

  it("deleting the whole workspace takes them along", async () => {
    const { workspace, agent } = await setup();
    await recordAgentCall(agent, call());
    await getDb().delete(workspaces).where(eq(workspaces.id, workspace.id));
    const mine = eq(auditLog.workspaceId, workspace.id);
    expect(await getDb().select().from(auditLog).where(mine)).toEqual([]);
  });
});

describe("reading", () => {
  let admin: Actor;
  let workspace: { id: string; slug: string };
  let agent: Actor;
  let other: Actor;
  beforeAll(async () => {
    const made = await setup();
    ({ admin, workspace, agent } = made);
    other = (await makeAgent(workspace, made.ana.id, "Codex")).actor;
    for (let i = 0; i < 5; i++) {
      await recordAgentCall(agent, call({ input: { i } }));
    }
    await recordAgentCall(other, call({ name: "add_finding" }));
    await recordAgentCall(
      other,
      call({ name: "add_finding", outcome: "error", error: "x" }),
    );
  });

  it("newest first, in pages that never skip or repeat, also with new calls", async () => {
    const first = await listAuditLog(admin, { limit: 3 });
    await recordAgentCall(agent, call({ name: "list_incidents" }));
    const second = await listAuditLog(admin, {
      limit: 10,
      before: first.nextBefore,
    });
    expect(second.nextBefore).toBeUndefined();
    const ids = [...first.items, ...second.items].map((item) => item.id);
    expect(ids).toHaveLength(7);
    expect(ids).toEqual([...new Set(ids)].sort().reverse());
  });

  it("filters by agent, call and result, and offers what there is", async () => {
    const { items } = await listAuditLog(admin, {
      agentId: other.id,
      name: "add_finding",
      outcome: "error",
    });
    expect(items).toHaveLength(1);
    const { agents, names } = await listAuditLog(admin);
    expect(agents.map((a) => a.name)).toEqual(["Claude Code", "Codex"]);
    expect(names).toEqual(expect.arrayContaining(["add_finding"]));
    await expect(listAuditLog(admin, { outcome: "bad" })).rejects.toThrow(
      ValidationFailed,
    );
  });

  it("for admins and responders; not viewers, agents or other workspaces", async () => {
    const { actor: bo } = await addMember(workspace, "Bo", "responder");
    expect((await listAuditLog(bo)).items.length).toBeGreaterThan(0);
    const { actor: viewer } = await addMember(workspace, "Cy", "viewer");
    for (const actor of [viewer, agent]) {
      await expect(listAuditLog(actor)).rejects.toThrow(Forbidden);
    }
    const { admin: stranger } = await setup();
    expect(await listAuditLog(stranger)).toMatchObject({
      items: [],
      names: [],
    });
  });
});
