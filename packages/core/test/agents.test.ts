import { randomUUIDv7 } from "node:crypto";
import { describe, expect, test } from "vitest";
import { getAgentContext } from "../src/agents/service";
import { NotFound } from "../src/errors";
import { createIncident, listIncidents } from "../src/incidents/service";
import { deleteAgent, makeAgent, makeUser, makeWorkspace } from "./helpers";

describe("getAgentContext", () => {
  test("an agent id becomes an actor in the agent's own workspace", async () => {
    const ana = await makeUser("Ana");
    const { workspace } = await makeWorkspace(ana);
    const { agent } = await makeAgent(workspace, ana.id, "Claude Code");

    expect(await getAgentContext({ agentId: agent.id })).toEqual({
      agent: { id: agent.id, name: "Claude Code" },
      actor: {
        type: "agent",
        id: agent.id,
        workspaceId: workspace.id,
        role: "viewer",
      },
    });
  });

  test("the actor can read but not write (an id carries no scope)", async () => {
    const ana = await makeUser("Ana");
    const { workspace } = await makeWorkspace(ana);
    const { agent } = await makeAgent(workspace, ana.id);
    const { actor } = await getAgentContext({ agentId: agent.id });

    expect((await listIncidents(actor)).items).toEqual([]);
    await expect(
      createIncident(actor, { title: "x", severity: "SEV1" }),
    ).rejects.toThrow(/viewer/);
  });

  test("an unknown id, a user's id and something that is no id are all NotFound", async () => {
    const ana = await makeUser("Ana");
    for (const agentId of [randomUUIDv7(), ana.id, "claude", "", undefined]) {
      await expect(getAgentContext({ agentId })).rejects.toThrow(NotFound);
    }
  });

  test("a deleted agent is NotFound on the next call", async () => {
    const ana = await makeUser("Ana");
    const { workspace } = await makeWorkspace(ana);
    const { agent } = await makeAgent(workspace, ana.id);
    await getAgentContext({ agentId: agent.id });

    await deleteAgent(agent.id);
    await expect(getAgentContext({ agentId: agent.id })).rejects.toThrow(
      NotFound,
    );
  });
});
