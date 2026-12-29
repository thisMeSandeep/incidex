import { randomUUIDv7 } from "node:crypto";
import { agents, agentTokens } from "@incidex/db";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import type { Actor } from "../src/actor";
import * as agentsData from "../src/agents/data";
import {
  authenticateAgentToken,
  createAgent,
  createAgentToken,
  disableAgent,
  enableAgent,
  listAgents,
  listAgentTokens,
  revokeAgentToken,
} from "../src/agents/service";
import { getDb } from "../src/db";
import {
  Conflict,
  Forbidden,
  NotFound,
  Unauthenticated,
  ValidationFailed,
} from "../src/errors";
import { createIncident, listIncidents } from "../src/incidents/service";
import { changeMemberRole } from "../src/members/service";
import {
  addMember,
  deleteAgent,
  makeAgent,
  makeUser,
  makeWorkspace,
} from "./helpers";

let admin: Actor;
let responder: Actor;
let viewer: Actor;
let agentActor: Actor;
let otherAdmin: Actor;
let agentId: string;

beforeAll(async () => {
  const ana = await makeUser("Ana");
  const { workspace, actor } = await makeWorkspace(ana);
  admin = actor;
  responder = (await addMember(workspace, "Bo", "responder")).actor;
  viewer = (await addMember(workspace, "Cy", "viewer")).actor;
  const made = await makeAgent(workspace, ana.id, "Main agent");
  agentId = made.agent.id;
  agentActor = made.actor;
  otherAdmin = (await makeWorkspace(await makeUser("Eve"))).actor;
});

afterEach(() => vi.restoreAllMocks());

const newToken = (scope: "read" | "read_write" = "read") =>
  createAgentToken(admin, { agentId, scope });

async function tokenRow(id: string) {
  const [row] = await getDb()
    .select()
    .from(agentTokens)
    .where(eq(agentTokens.id, id));
  if (!row) throw new Error("no such token");
  return row;
}

describe("createAgent", () => {
  test("an admin names the agent; the name is trimmed", async () => {
    const name = `Claude ${randomUUIDv7().slice(-6)}`;
    const agent = await createAgent(admin, { name: `  ${name} ` });
    expect(agent.name).toBe(name);
    expect((await listAgents(admin)).map((a) => a.id)).toContain(agent.id);
  });

  test("the same name in any case is a Conflict; in another workspace it is fine", async () => {
    await createAgent(admin, { name: "Codex" });
    await expect(createAgent(admin, { name: "cODEX" })).rejects.toThrow(
      Conflict,
    );
    await createAgent(otherAdmin, { name: "Codex" });
  });

  test.each([{ name: "  " }, { name: "x".repeat(101) }, {}])(
    "refuses %j",
    async (input) => {
      await expect(createAgent(admin, input)).rejects.toThrow(ValidationFailed);
    },
  );
});

describe("who may manage agents and tokens", () => {
  test("a responder does all of it, also with a token someone else made", async () => {
    const { id: tokenId } = await newToken();
    const agent = await createAgent(responder, { name: "Bo's agent" });
    expect((await listAgents(responder)).map((a) => a.id)).toContain(agent.id);
    const { id, token } = await createAgentToken(responder, {
      agentId: agent.id,
      scope: "read_write",
    });
    expect((await authenticateAgentToken(token)).actor.role).toBe("responder");
    expect((await listAgentTokens(responder)).map((t) => t.id)).toEqual(
      expect.arrayContaining([id, tokenId]),
    );
    await revokeAgentToken(responder, { tokenId });
    expect((await tokenRow(tokenId)).revokedAt).not.toBeNull();
  });

  test("not viewers, and not agents, also with a read_write token", async () => {
    const { id: tokenId } = await newToken();
    expect(agentActor.role).toBe("responder");
    for (const actor of [viewer, agentActor]) {
      const attempts = [
        createAgent(actor, { name: "Mine" }),
        listAgents(actor),
        createAgentToken(actor, { agentId, scope: "read" }),
        listAgentTokens(actor),
        revokeAgentToken(actor, { tokenId }),
        disableAgent(actor, { agentId }),
        enableAgent(actor, { agentId }),
      ];
      for (const attempt of attempts) {
        await expect(attempt).rejects.toThrow(Forbidden);
      }
    }
    expect((await tokenRow(tokenId)).revokedAt).toBeNull();
  });

  test("another workspace's agents and tokens are NotFound, and not listed", async () => {
    const { id: tokenId } = await newToken();
    await expect(
      createAgentToken(otherAdmin, { agentId, scope: "read" }),
    ).rejects.toThrow(NotFound);
    await expect(revokeAgentToken(otherAdmin, { tokenId })).rejects.toThrow(
      NotFound,
    );
    for (const change of [disableAgent, enableAgent]) {
      await expect(change(otherAdmin, { agentId })).rejects.toThrow(NotFound);
    }
    expect((await tokenRow(tokenId)).revokedAt).toBeNull();
    expect(await listAgentTokens(otherAdmin)).toEqual([]);
    expect((await listAgents(otherAdmin)).map((a) => a.id)).not.toContain(
      agentId,
    );
  });
});

describe("createAgentToken", () => {
  test("only the hash is stored, and the token is never shown again", async () => {
    const { id, token } = await newToken();
    expect(token).toMatch(/^inx_[A-Za-z0-9_-]{43}$/);
    const row = await tokenRow(id);
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(token);
    const listed = JSON.stringify(await listAgentTokens(admin));
    expect(listed).toContain(id);
    expect(listed).not.toContain(token);
    expect(listed).not.toContain(row.tokenHash);
  });

  test("one agent can have several, each different", async () => {
    const [a, b] = [await newToken(), await newToken()];
    expect(a.token).not.toBe(b.token);
    for (const { token } of [a, b]) {
      expect((await authenticateAgentToken(token)).agent.id).toBe(agentId);
    }
  });

  test("refuses an unknown scope with the allowed ones, and an unknown agent", async () => {
    await expect(
      createAgentToken(admin, { agentId, scope: "admin" }),
    ).rejects.toThrow("scope must be one of read, read_write");
    await expect(
      createAgentToken(admin, { agentId: randomUUIDv7(), scope: "read" }),
    ).rejects.toThrow(NotFound);
  });
});

describe("authenticateAgentToken", () => {
  test("a read token acts as a viewer: it reads and cannot write", async () => {
    const { token } = await newToken("read");
    const { actor } = await authenticateAgentToken(token);
    expect(actor).toEqual({
      type: "agent",
      id: agentId,
      workspaceId: admin.workspaceId,
      role: "viewer",
    });
    await listIncidents(actor);
    await expect(
      createIncident(actor, { title: "x", severity: "SEV1" }),
    ).rejects.toThrow(Forbidden);
  });

  test("a read_write token acts as a responder, and what it writes is the agent's", async () => {
    const { token } = await newToken("read_write");
    const { actor } = await authenticateAgentToken(token);
    expect(actor.role).toBe("responder");
    const incident = await createIncident(actor, {
      title: "x",
      severity: "SEV1",
    });
    expect(incident).toMatchObject({
      createdByType: "agent",
      createdByName: "Main agent",
    });
  });

  test("wrong, revoked, malformed and missing tokens get one identical answer", async () => {
    const revoked = await newToken();
    await revokeAgentToken(admin, { tokenId: revoked.id });
    const { token, id } = await newToken();
    const messages = new Set<string>();
    for (const bad of [
      `inx_${"A".repeat(43)}`,
      revoked.token,
      `${token}x`,
      ` ${token}`,
      token.slice(4),
      token.toUpperCase(),
      id, // the token's id is not a secret
      (await tokenRow(id)).tokenHash, // a leaked hash is useless
      agentId, // what the stdio server accepted in step 3.1
      "",
      undefined,
      null,
      { token },
    ]) {
      const error = await authenticateAgentToken(bad).catch((e) => e);
      expect(error).toBeInstanceOf(Unauthenticated);
      messages.add(error.message);
    }
    expect(messages.size).toBe(1);
  });

  test("something that is no token never reaches the database", async () => {
    const lookup = vi.spyOn(agentsData, "findTokenByHash");
    await expect(authenticateAgentToken("junk")).rejects.toThrow(
      Unauthenticated,
    );
    expect(lookup).not.toHaveBeenCalled();
  });

  test("revoking takes effect on the next use, and leaves the agent's other tokens", async () => {
    const [revoked, kept] = [await newToken(), await newToken()];
    await authenticateAgentToken(revoked.token);
    await revokeAgentToken(admin, { tokenId: revoked.id });
    await expect(authenticateAgentToken(revoked.token)).rejects.toThrow(
      Unauthenticated,
    );
    await authenticateAgentToken(kept.token);
  });

  test("deleting the agent removes its tokens", async () => {
    const agent = await createAgent(admin, { name: "Short-lived" });
    const { token } = await createAgentToken(admin, {
      agentId: agent.id,
      scope: "read",
    });
    await authenticateAgentToken(token);
    await deleteAgent(agent.id);
    await expect(authenticateAgentToken(token)).rejects.toThrow(
      Unauthenticated,
    );
  });

  test("the token keeps working when the admin who made it is demoted", async () => {
    const { workspace, actor } = await makeWorkspace(await makeUser("Fay"));
    const second = await addMember(workspace, "Gus", "admin");
    const agent = await createAgent(second.actor, { name: "CI" });
    const { token } = await createAgentToken(second.actor, {
      agentId: agent.id,
      scope: "read",
    });
    await changeMemberRole(actor, {
      userId: second.user.id,
      role: "viewer",
    });
    await authenticateAgentToken(token);
  });

  test("a database failure is not reported as a bad token", async () => {
    const { token } = await newToken();
    vi.spyOn(agentsData, "findTokenByHash").mockRejectedValue(
      new Error("connection refused"),
    );
    const error = await authenticateAgentToken(token).catch((e) => e);
    expect(error).not.toBeInstanceOf(Unauthenticated);
  });
});

describe("last used", () => {
  test("is set on first use and then at most once a minute", async () => {
    const { id, token } = await newToken();
    expect((await tokenRow(id)).lastUsedAt).toBeNull();
    await authenticateAgentToken(token);
    const first = (await tokenRow(id)).lastUsedAt;
    expect(first).not.toBeNull();

    // Not only unchanged: no write is even attempted.
    const touch = vi.spyOn(agentsData, "touchToken");
    await authenticateAgentToken(token);
    expect(touch).not.toHaveBeenCalled();
    expect((await tokenRow(id)).lastUsedAt).toEqual(first);

    // Two calls can both decide to record it; the statement itself checks again.
    await agentsData.touchToken(getDb(), admin.workspaceId, id);
    expect((await tokenRow(id)).lastUsedAt).toEqual(first);

    await getDb()
      .update(agentTokens)
      .set({ lastUsedAt: sql`now() - interval '2 minutes'` })
      .where(eq(agentTokens.id, id));
    await authenticateAgentToken(token);
    const later = (await tokenRow(id)).lastUsedAt;
    expect(Date.now() - (later?.getTime() ?? 0)).toBeLessThan(30_000);
  });

  test("failing to record it does not fail the call", async () => {
    const { token } = await newToken();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(agentsData, "touchToken").mockRejectedValue(new Error("down"));
    expect((await authenticateAgentToken(token)).agent.id).toBe(agentId);
  });

  test("a refused token is not recorded as used", async () => {
    const { id, token } = await newToken();
    await revokeAgentToken(admin, { tokenId: id });
    await authenticateAgentToken(token).catch(() => {});
    expect((await tokenRow(id)).lastUsedAt).toBeNull();
  });
});

describe("revokeAgentToken", () => {
  test("revoking again changes nothing: the first time is kept", async () => {
    const { id: tokenId } = await newToken();
    const first = await revokeAgentToken(admin, { tokenId });
    await new Promise((done) => setTimeout(done, 20)); // a later time would differ
    const again = await revokeAgentToken(admin, { tokenId });
    expect(again.revokedAt).toEqual(first.revokedAt);
  });

  test("an unknown token is NotFound", async () => {
    await expect(
      revokeAgentToken(admin, { tokenId: randomUUIDv7() }),
    ).rejects.toThrow(NotFound);
  });
});

describe("disabling an agent", () => {
  async function made() {
    const name = `Off ${randomUUIDv7().slice(-6)}`;
    const agent = await createAgent(admin, { name });
    const token = () =>
      createAgentToken(admin, { agentId: agent.id, scope: "read" });
    return { agentId: agent.id, name, token };
  }

  test("stops every token on the next use, and enabling brings back only those that worked", async () => {
    const { agentId, token } = await made();
    const [kept, second, revoked] = [
      await token(),
      await token(),
      await token(),
    ];
    await revokeAgentToken(admin, { tokenId: revoked.id });
    await authenticateAgentToken(kept.token);

    await disableAgent(responder, { agentId });
    for (const { token } of [kept, second]) {
      await expect(authenticateAgentToken(token)).rejects.toThrow(
        /agent is disabled/,
      );
    }
    // A revoked token learns nothing about its agent.
    await expect(authenticateAgentToken(revoked.token)).rejects.toThrow(
      /not valid/,
    );
    expect((await tokenRow(second.id)).lastUsedAt).toBeNull();

    await enableAgent(responder, { agentId });
    await authenticateAgentToken(kept.token);
    await expect(authenticateAgentToken(revoked.token)).rejects.toThrow(
      Unauthenticated,
    );
  });

  test("two people at once, and again later: the first time is kept", async () => {
    const { agentId } = await made();
    const both = await Promise.all([
      disableAgent(admin, { agentId }),
      disableAgent(responder, { agentId }),
    ]);
    const again = await disableAgent(admin, { agentId });
    for (const { disabledAt } of both) {
      expect(disabledAt).toEqual(again.disabledAt);
    }
    await enableAgent(admin, { agentId });
    expect((await enableAgent(admin, { agentId })).disabledAt).toBeNull();
  });

  test("it gets no new token, and its name stays taken", async () => {
    const { agentId, name, token } = await made();
    await disableAgent(admin, { agentId });
    await expect(token()).rejects.toThrow(/Enable it first/);
    await expect(createAgent(admin, { name })).rejects.toThrow(Conflict);
    const listed = (await listAgents(admin)).find((a) => a.id === agentId);
    expect(listed?.disabledAt).toBeInstanceOf(Date);
    const [row] = await getDb()
      .select()
      .from(agents)
      .where(eq(agents.id, agentId));
    expect(row?.name).toBe(name);
  });
});

describe("a token's end and label", () => {
  test("works until it expires, and then says so", async () => {
    const { id, token, expiresAt } = await createAgentToken(admin, {
      agentId,
      scope: "read",
      expiresInDays: "30", // as a form sends it
    });
    const days = ((expiresAt?.getTime() ?? 0) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
    await authenticateAgentToken(token);

    const expire = getDb().update(agentTokens).set({ expiresAt: sql`now()` });
    await expire.where(eq(agentTokens.id, id));
    await expect(authenticateAgentToken(token)).rejects.toThrow(/has expired/);
    // Once revoked it is like any other token that never was.
    await revokeAgentToken(admin, { tokenId: id });
    await expect(authenticateAgentToken(token)).rejects.toThrow(/not valid/);
  });

  test("both can be left out, as an empty form field too", async () => {
    for (const empty of [{}, { label: "  ", expiresInDays: "" }]) {
      const { id } = await createAgentToken(admin, {
        agentId,
        scope: "read",
        ...empty,
      });
      expect(await tokenRow(id)).toMatchObject({
        label: null,
        expiresAt: null,
      });
    }
  });

  test("a label is one line, and listed", async () => {
    const { id } = await createAgentToken(admin, {
      agentId,
      scope: "read",
      label: " build\n server ",
    });
    const listed = (await listAgentTokens(admin)).find((t) => t.id === id);
    expect(listed?.label).toBe("build server");
  });

  test.each([
    { label: "x".repeat(61) },
    { expiresInDays: 0 },
    { expiresInDays: 1.5 },
    { expiresInDays: 366 },
    { expiresInDays: "soon" },
  ])("refuses %j", async (more) => {
    await expect(
      createAgentToken(admin, { agentId, scope: "read", ...more }),
    ).rejects.toThrow(ValidationFailed);
  });
});
