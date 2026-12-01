import { actionItems, findings, timelineEvents } from "@incidex/db";
import { beforeEach, describe, expect, test } from "vitest";
import { createActionItem } from "../src/action-items/service";
import type { Actor } from "../src/actor";
import { getDb } from "../src/db";
import { Conflict, ValidationFailed } from "../src/errors";
import { addFinding } from "../src/findings/service";
import { createIncident, listIncidents } from "../src/incidents/service";
import { addTimelineEvent } from "../src/timeline-events/service";
import { makeAgent, makeUser, makeWorkspace } from "./helpers";

let admin: Actor;
let agent: Actor;
let otherAgent: Actor;
let incidentId: string;

const open = async () =>
  (await createIncident(admin, { title: "Busy", severity: "SEV3" })).id;

beforeEach(async () => {
  const ana = await makeUser("Ana");
  const made = await makeWorkspace(ana);
  admin = made.actor;
  agent = (await makeAgent(made.workspace, ana.id)).actor;
  otherAgent = (await makeAgent(made.workspace, ana.id)).actor;
  incidentId = await open();
});

/** Rows as if this agent had written them, without hundreds of calls. */
const rows = <T>(count: number, row: T) =>
  Array.from({ length: count }, () => ({
    workspaceId: agent.workspaceId,
    incidentId,
    createdByAgentId: agent.id,
    ...row,
  }));

const kinds = [
  {
    name: "timeline events",
    max: 500,
    fill: (n: number) =>
      getDb()
        .insert(timelineEvents)
        .values(
          rows(n, {
            occurredAt: new Date(),
            eventType: "action" as const,
            body: "x",
          }),
        ),
    add: (actor: Actor, id: string) =>
      addTimelineEvent(actor, {
        incidentId: id,
        eventType: "action",
        body: "x",
      }),
  },
  {
    name: "findings",
    max: 100,
    fill: (n: number) =>
      getDb()
        .insert(findings)
        .values(
          rows(n, {
            kind: "hypothesis" as const,
            statement: "x",
            confidence: "low" as const,
          }),
        ),
    add: (actor: Actor, id: string) =>
      addFinding(actor, {
        incidentId: id,
        kind: "hypothesis",
        statement: "x",
        confidence: "low",
      }),
  },
  {
    name: "action items",
    max: 100,
    fill: (n: number) =>
      getDb()
        .insert(actionItems)
        .values(rows(n, { title: "x" })),
    add: (actor: Actor, id: string) =>
      createActionItem(actor, { incidentId: id, title: "x" }),
  },
];

describe.each(kinds)("$name per agent and incident", ({ max, fill, add }) => {
  test("the last one fits, the next is refused, and nobody else is affected", async () => {
    await fill(max - 1);
    await add(agent, incidentId);
    const refused = add(agent, incidentId);
    await expect(refused).rejects.toThrow(Conflict);
    await expect(refused).rejects.toThrow(/Stop adding more/);

    await add(admin, incidentId);
    await add(otherAgent, incidentId);
    await add(agent, await open()); // another incident
  });
});

describe("NUL characters", () => {
  test("are refused by name, for people and agents", async () => {
    for (const actor of [admin, agent]) {
      const attempt = createIncident(actor, {
        title: "fine",
        description: "binary \0 log",
        severity: "SEV4",
      });
      await expect(attempt).rejects.toThrow(ValidationFailed);
      await expect(attempt).rejects.toMatchObject({
        fieldErrors: { description: expect.stringMatching(/NUL/) },
      });
      await expect(listIncidents(actor, { q: "a\0" })).rejects.toThrow(/NUL/);
    }
  });

  test("other unusual characters are kept", async () => {
    const title = "Tab\there, 日本, 🔥, \u0001";
    const incident = await createIncident(admin, { title, severity: "SEV4" });
    expect(incident.title).toBe(title);
  });
});
