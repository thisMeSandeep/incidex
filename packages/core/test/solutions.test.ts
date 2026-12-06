// Solutions (step 5.1): who may record, edit and delete them, what is accepted, and how they
// are linked to incidents. Against real Postgres, like every core test.
import { randomUUIDv7 } from "node:crypto";
import { incidents, solutions } from "@incidex/db";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Actor } from "../src/actor";
import {
  authenticateAgentToken,
  createAgentToken,
} from "../src/agents/service";
import { getDb } from "../src/db";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "../src/errors";
import * as incidentsData from "../src/incidents/data";
import { createIncident } from "../src/incidents/service";
import {
  deleteSolution,
  getSolution,
  listIncidentSolutions,
  listSolutions,
  recordSolution,
  updateSolution,
} from "../src/solutions/service";
import { addMember, makeAgent, makeUser, makeWorkspace } from "./helpers";

/** A workspace with one member of each role, an agent, and one incident. */
async function setup() {
  const adminUser = await makeUser("Admin");
  const { actor: admin, workspace } = await makeWorkspace(adminUser);
  const { actor: responder } = await addMember(
    workspace,
    "Responder",
    "responder",
  );
  const { actor: viewer } = await addMember(workspace, "Viewer", "viewer");
  const { actor: agent } = await makeAgent(workspace, admin.id, "Claude Code");
  const { id: incidentId } = await createIncident(responder, {
    title: "Checkout returns 500",
    severity: "SEV2",
  });
  return { workspace, admin, responder, viewer, agent, incidentId };
}

const fix = (overrides: Record<string, unknown> = {}) => ({
  title: "Checkout 500s: pool too small after v2.14",
  symptoms: "ERROR: remaining connection slots are reserved",
  rootCause: "v2.14 lowered the pool to 10 connections",
  fix: "Set DB_POOL_SIZE=50 and redeploy",
  ...overrides,
});

async function fieldErrors(promise: Promise<unknown>) {
  const error = await promise.catch((e) => e);
  expect(error).toBeInstanceOf(ValidationFailed);
  return (error as ValidationFailed).fieldErrors;
}

describe("recording", () => {
  it("a responder records one on an incident; the incident lists it", async () => {
    const { responder, viewer, incidentId } = await setup();
    const solution = await recordSolution(
      responder,
      fix({
        incidentId,
        link: "https://github.com/acme/api/pull/42",
        tags: "Postgres, connection-pool, POSTGRES",
      }),
    );
    expect(solution).toMatchObject({
      incidentId,
      incidentTitle: "Checkout returns 500",
      link: "https://github.com/acme/api/pull/42",
      tags: ["postgres", "connection-pool"],
      usageCount: 0,
      createdByType: "human",
      createdByName: "Responder",
      updatedByType: null,
    });
    expect(await listIncidentSolutions(viewer, { incidentId })).toEqual([
      solution,
    ]);
    expect(await getSolution(viewer, { solutionId: solution.id })).toEqual(
      solution,
    );
  });

  it("a person may record one without an incident; root cause, link and tags are optional", async () => {
    const { responder } = await setup();
    const solution = await recordSolution(responder, {
      title: "Restart the stuck worker",
      symptoms: "Jobs pile up in the queue",
      fix: "Restart the worker",
      incidentId: "",
    });
    expect(solution).toMatchObject({
      incidentId: null,
      incidentTitle: null,
      rootCause: "",
      link: "",
      tags: [],
    });
  });

  it("an agent must link it to an incident", async () => {
    const { agent, incidentId } = await setup();
    const errors = await fieldErrors(recordSolution(agent, fix()));
    expect(errors.incidentId).toMatch(/give incidentId/);
    await expect(
      recordSolution(agent, fix({ incidentId })),
    ).resolves.toMatchObject({ createdByType: "agent" });
  });

  it("requires a title, symptoms and a fix, with one message per field", async () => {
    const { responder } = await setup();
    const errors = await fieldErrors(
      recordSolution(responder, { title: " ", symptoms: "", fix: "\n" }),
    );
    expect(Object.keys(errors).sort()).toEqual(["fix", "symptoms", "title"]);
    expect(
      await fieldErrors(
        recordSolution(responder, fix({ fix: "x".repeat(10_001) })),
      ),
    ).toHaveProperty("fix");
  });

  it("accepts only http(s) links, so a stored link can never run script", async () => {
    const { responder } = await setup();
    for (const link of [
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "ftp://example.com/x",
      "github.com/acme/api/pull/42",
    ]) {
      const errors = await fieldErrors(
        recordSolution(responder, fix({ link })),
      );
      expect(errors.link).toMatch(/http or https/);
    }
  });

  it("checks tags: letters, digits and dashes, at most 10", async () => {
    const { responder } = await setup();
    expect(
      (await fieldErrors(recordSolution(responder, fix({ tags: ["a b"] }))))
        .tags,
    ).toMatch(/letters, digits and dashes/);
    const eleven = Array.from({ length: 11 }, (_, i) => `t${i}`);
    expect(
      (await fieldErrors(recordSolution(responder, fix({ tags: eleven }))))
        .tags,
    ).toMatch(/At most 10/);
  });

  it("refuses viewers and read-only agents", async () => {
    const { viewer, workspace, admin, incidentId } = await setup();
    await expect(
      recordSolution(viewer, fix({ incidentId })),
    ).rejects.toBeInstanceOf(Forbidden);
    const { agent: readOnly } = await makeAgent(
      workspace,
      admin.id,
      "Reader",
      "viewer",
    );
    const readActor: Actor = {
      type: "agent",
      id: readOnly.id,
      workspaceId: workspace.id,
      role: "viewer",
    };
    await expect(
      recordSolution(readActor, fix({ incidentId })),
    ).rejects.toThrow(/read-only/);
  });

  it("another workspace's incident is NotFound, and nothing is written", async () => {
    const { incidentId } = await setup();
    const outsider = await makeWorkspace(await makeUser("Outsider"));
    await expect(
      recordSolution(outsider.actor, fix({ incidentId })),
    ).rejects.toBeInstanceOf(NotFound);
    expect(
      await getDb()
        .select()
        .from(solutions)
        .where(eq(solutions.workspaceId, outsider.workspace.id)),
    ).toHaveLength(0);
  });

  it("an agent records at most 20 on one incident; people have no limit", async () => {
    const { agent, responder, incidentId } = await setup();
    for (let i = 0; i < 20; i += 1) {
      await recordSolution(agent, fix({ incidentId, title: `Fix ${i}` }));
    }
    await expect(
      recordSolution(agent, fix({ incidentId })),
    ).rejects.toBeInstanceOf(Conflict);
    await expect(
      recordSolution(responder, fix({ incidentId })),
    ).resolves.toBeDefined();
  });

  it("a retry with the same idempotency key records it once", async () => {
    const { admin, workspace, incidentId } = await setup();
    const { agent } = await makeAgent(workspace, admin.id, "Retrier");
    const { token } = await createAgentToken(admin, {
      agentId: agent.id,
      scope: "read_write",
    });
    const { actor, tokenId } = await authenticateAgentToken(token);
    const key = `record-solution-${randomUUIDv7()}`;
    const [first, second] = await Promise.all([
      recordSolution(actor, fix({ incidentId }), { tokenId, key }),
      recordSolution(actor, fix({ incidentId }), { tokenId, key }),
    ]);
    expect(second.id).toBe(first.id);
    expect(await listIncidentSolutions(actor, { incidentId })).toHaveLength(1);
  });
});

describe("reading", () => {
  it("lists the workspace's newest first, a page at a time", async () => {
    const { responder, viewer } = await setup();
    const made = [];
    for (let i = 0; i < 3; i += 1) {
      made.push(await recordSolution(responder, fix({ title: `S${i}` })));
    }
    const first = await listSolutions(viewer, { limit: 2 });
    expect(first.items.map((s) => s.title)).toEqual(["S2", "S1"]);
    expect(first.nextCursor).toBe(made[1]?.id);
    const second = await listSolutions(viewer, {
      limit: 2,
      cursor: first.nextCursor,
    });
    expect(second.items.map((s) => s.title)).toEqual(["S0"]);
    expect(second.nextCursor).toBeUndefined();
    await expect(
      listSolutions(viewer, { cursor: "not-a-uuid" }),
    ).rejects.toBeInstanceOf(ValidationFailed);
  });

  it("another workspace's solution, an unknown id and a malformed one are NotFound", async () => {
    const { responder } = await setup();
    const solution = await recordSolution(responder, fix());
    const outsider = await makeWorkspace(await makeUser("Outsider"));
    for (const solutionId of [solution.id, randomUUIDv7(), "nope"]) {
      await expect(
        getSolution(outsider.actor, { solutionId }),
      ).rejects.toBeInstanceOf(NotFound);
    }
    expect((await listSolutions(outsider.actor)).items).toEqual([]);
    await expect(
      listIncidentSolutions(outsider.actor, {
        incidentId: solution.incidentId ?? randomUUIDv7(),
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});

describe("editing", () => {
  it("changes only the fields given and records the editor", async () => {
    const { agent, responder, incidentId } = await setup();
    const solution = await recordSolution(agent, fix({ incidentId }));
    const edited = await updateSolution(responder, {
      solutionId: solution.id,
      fix: "Set DB_POOL_SIZE=60",
    });
    expect(edited).toMatchObject({
      fix: "Set DB_POOL_SIZE=60",
      symptoms: solution.symptoms,
      createdByType: "agent",
      updatedByName: "Responder",
      updatedByType: "human",
    });
    expect(
      await fieldErrors(updateSolution(responder, { solutionId: solution.id })),
    ).toHaveProperty("form");
  });

  it("moves it to another incident, or unlinks it", async () => {
    const { responder, incidentId } = await setup();
    const { id: other } = await createIncident(responder, {
      title: "Search is slow",
      severity: "SEV3",
    });
    const solution = await recordSolution(responder, fix({ incidentId }));
    const moved = await updateSolution(responder, {
      solutionId: solution.id,
      incidentId: other,
    });
    expect(moved).toMatchObject({
      incidentId: other,
      incidentTitle: "Search is slow",
    });
    expect(await listIncidentSolutions(responder, { incidentId })).toEqual([]);
    const unlinked = await updateSolution(responder, {
      solutionId: solution.id,
      incidentId: "",
    });
    expect(unlinked.incidentId).toBeNull();
  });

  it("moving to another workspace's incident is NotFound and changes nothing", async () => {
    const { responder, incidentId } = await setup();
    const solution = await recordSolution(responder, fix({ incidentId }));
    const outsider = await makeWorkspace(await makeUser("Outsider"));
    const { id: theirs } = await createIncident(outsider.actor, {
      title: "Theirs",
      severity: "SEV3",
    });
    await expect(
      updateSolution(responder, {
        solutionId: solution.id,
        incidentId: theirs,
      }),
    ).rejects.toBeInstanceOf(NotFound);
    expect(
      (await getSolution(responder, { solutionId: solution.id })).incidentId,
    ).toBe(incidentId);
  });

  it("an agent edits only its own, and cannot unlink it", async () => {
    const { agent, responder, admin, workspace, incidentId } = await setup();
    const theirs = await recordSolution(responder, fix({ incidentId }));
    await expect(
      updateSolution(agent, { solutionId: theirs.id, fix: "Mine now" }),
    ).rejects.toBeInstanceOf(Forbidden);

    const own = await recordSolution(agent, fix({ incidentId }));
    await expect(
      updateSolution(agent, { solutionId: own.id, fix: "Pool to 50" }),
    ).resolves.toMatchObject({ updatedByType: "agent" });
    expect(
      (
        await fieldErrors(
          updateSolution(agent, { solutionId: own.id, incidentId: null }),
        )
      ).incidentId,
    ).toMatch(/give incidentId/);

    const { actor: otherAgent } = await makeAgent(workspace, admin.id);
    await expect(
      updateSolution(otherAgent, { solutionId: own.id, fix: "Mine" }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("another workspace's solution is NotFound", async () => {
    const { responder } = await setup();
    const solution = await recordSolution(responder, fix());
    const outsider = await makeWorkspace(await makeUser("Outsider"));
    await expect(
      updateSolution(outsider.actor, {
        solutionId: solution.id,
        title: "Taken over",
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});

describe("deleting", () => {
  it("people delete; agents and viewers cannot; other workspaces get NotFound", async () => {
    const { agent, viewer, responder, incidentId } = await setup();
    const own = await recordSolution(agent, fix({ incidentId }));
    await expect(deleteSolution(agent, { solutionId: own.id })).rejects.toThrow(
      /Agents can't delete/,
    );
    await expect(
      deleteSolution(viewer, { solutionId: own.id }),
    ).rejects.toBeInstanceOf(Forbidden);
    const outsider = await makeWorkspace(await makeUser("Outsider"));
    await expect(
      deleteSolution(outsider.actor, { solutionId: own.id }),
    ).rejects.toBeInstanceOf(NotFound);

    await deleteSolution(responder, { solutionId: own.id });
    await expect(
      getSolution(responder, { solutionId: own.id }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      deleteSolution(responder, { solutionId: own.id }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});

describe("the incident it came from", () => {
  it("deleting the incident keeps the solution and clears the link", async () => {
    const { responder, incidentId } = await setup();
    const solution = await recordSolution(responder, fix({ incidentId }));
    // No service deletes incidents yet (parked); the key's SET NULL (incident_id) is what counts.
    await getDb().delete(incidents).where(eq(incidents.id, incidentId));
    const kept = await getSolution(responder, { solutionId: solution.id });
    expect(kept).toMatchObject({ incidentId: null, fix: solution.fix });
  });

  it("while a solution is being linked, the incident cannot be deleted", async () => {
    const { workspace, incidentId } = await setup();
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked!: () => void;
    const isLocked = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const holder = getDb().transaction(async (tx) => {
      expect(
        await incidentsData.lockIncidentKey(tx, workspace.id, incidentId),
      ).toBe(true);
      locked();
      await released;
    });
    await isLocked;
    // Another connection tries to delete it, and gives up after 200 ms of waiting.
    const deletion = getDb()
      .transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL lock_timeout = '200ms'`);
        await tx.delete(incidents).where(eq(incidents.id, incidentId));
      })
      .catch((error: unknown) => error);
    const error = (await deletion) as { cause?: { code?: string } };
    expect(error?.cause?.code).toBe("55P03"); // lock_not_available
    release();
    await holder;
  });
});
