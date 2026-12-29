// The approval queue (step 7.1): what an agent asks for, what a person decides, and everything
// that can happen in between.
import { randomUUIDv7 } from "node:crypto";
import { approvals } from "@incidex/db";
import type { IncidentStatus } from "@incidex/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Actor } from "../src/actor";
import { createAgentToken } from "../src/agents/service";
import * as approvalsData from "../src/approvals/data";
import {
  changeIncidentStatus,
  decideApproval,
  latestApproval,
  listApprovals,
  listPendingApprovals,
} from "../src/approvals/service";
import { getDb } from "../src/db";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "../src/errors";
import {
  createIncident,
  deleteIncident,
  getIncident,
  updateIncident,
} from "../src/incidents/service";
import { overview } from "../src/overview/service";
import { listTimelineEvents } from "../src/timeline-events/service";
import { addMember, makeAgent, makeUser, makeWorkspace } from "./helpers";

const REASON = "No errors for an hour after the rollback.";

async function setup(status: IncidentStatus = "mitigated") {
  const ana = await makeUser("Ana");
  const { actor: admin, workspace } = await makeWorkspace(ana);
  const { actor: responder } = await addMember(workspace, "Bo", "responder");
  const { actor: viewer } = await addMember(workspace, "Cy", "viewer");
  const { actor: agent } = await makeAgent(workspace, ana.id, "Claude Code");
  const { id: incidentId } = await createIncident(admin, {
    title: "Checkout 500s",
    severity: "SEV2",
  });
  if (status !== "investigating") {
    await updateIncident(admin, { incidentId, status });
  }
  const ask = async (
    to: IncidentStatus = status === "resolved" ? "investigating" : "resolved",
    actor: Actor = agent,
  ) => {
    const { approval } = await changeIncidentStatus(actor, {
      incidentId,
      status: to,
      reason: REASON,
    });
    if (!approval) throw new Error("no approval was needed");
    return approval;
  };
  const statusNow = async () =>
    (await getIncident(admin, { incidentId })).status;
  const lastEvent = async () =>
    (await listTimelineEvents(admin, { incidentId })).at(-1);
  return {
    workspace,
    admin,
    responder,
    viewer,
    agent,
    incidentId,
    ask,
    statusNow,
    lastEvent,
  };
}

describe("asking", () => {
  it("to resolve waits for a person: the incident and its timeline do not change", async () => {
    const { ask, statusNow, lastEvent, admin, incidentId } = await setup();
    const before = await lastEvent();
    expect(await ask()).toMatchObject({
      action: "resolve_incident",
      status: "pending",
      reason: REASON,
      agentName: "Claude Code",
      decidedByName: null,
    });
    expect(await statusNow()).toBe("mitigated");
    expect(await lastEvent()).toEqual(before);
    expect(await listPendingApprovals(admin, { incidentId })).toHaveLength(1);
  });

  it("other moves need nobody, and go to the timeline as the agent's", async () => {
    const { agent, incidentId, lastEvent } = await setup("investigating");
    const { incident, approval } = await changeIncidentStatus(agent, {
      incidentId,
      status: "mitigated",
    });
    expect(approval).toBeNull();
    expect(incident.status).toBe("mitigated");
    expect(await lastEvent()).toMatchObject({
      body: "Status changed from investigating to mitigated.",
      createdByType: "agent",
    });
  });

  it("for the status it already has does nothing", async () => {
    const { agent, incidentId } = await setup("resolved");
    const { approval, incident } = await changeIncidentStatus(agent, {
      incidentId,
      status: "resolved",
    });
    expect(approval).toBeNull();
    expect(incident.status).toBe("resolved");
  });

  it("needs a reason, and says so", async () => {
    const { agent, incidentId } = await setup();
    for (const reason of [undefined, "  "]) {
      await expect(
        changeIncidentStatus(agent, { incidentId, status: "resolved", reason }),
      ).rejects.toThrow(ValidationFailed);
    }
  });

  it("a resolved incident can only be asked back to investigating", async () => {
    const { ask } = await setup("resolved");
    await expect(ask("mitigated")).rejects.toThrow(/ask to reopen it/);
    expect((await ask()).action).toBe("reopen_incident");
  });

  it("twice, at once or by another agent, leaves one request", async () => {
    const { ask, workspace, admin, incidentId } = await setup();
    const { actor: other } = await makeAgent(workspace, admin.id, "Codex");
    const asked = await Promise.all([ask(), ask(), ask("resolved", other)]);
    expect(new Set(asked.map((a) => a.id)).size).toBe(1);
    expect(await listPendingApprovals(admin, { incidentId })).toHaveLength(1);
  });

  it("a retry with the same key gets the first answer, also after the decision", async () => {
    const { agent, admin, incidentId } = await setup();
    const { id: tokenId } = await createAgentToken(admin, {
      agentId: agent.id,
      scope: "read_write",
    });
    const input = { incidentId, status: "resolved", reason: REASON };
    const key = { tokenId, key: "resolve-it-1" };
    const first = await changeIncidentStatus(agent, input, key);
    await decideApproval(admin, {
      approvalId: first.approval?.id,
      decision: "rejected",
    });
    expect(await changeIncidentStatus(agent, input, key)).toEqual(first);
    expect(await listPendingApprovals(admin, { incidentId })).toEqual([]);
  });

  it("stops after ten requests on one incident", async () => {
    const { ask, admin } = await setup();
    for (let n = 0; n < 10; n++) {
      const { id } = await ask();
      await decideApproval(admin, { approvalId: id, decision: "rejected" });
    }
    await expect(ask()).rejects.toThrow(/the most an agent may add/);
  });

  it("a read-only token cannot, and another workspace's incident is NotFound", async () => {
    const { agent, incidentId } = await setup();
    const other = await setup();
    const input = { incidentId, status: "resolved", reason: REASON };
    await expect(
      changeIncidentStatus({ ...agent, role: "viewer" }, input),
    ).rejects.toThrow(Forbidden);
    await expect(changeIncidentStatus(other.agent, input)).rejects.toThrow(
      NotFound,
    );
  });
});

describe("deciding", () => {
  it("approving resolves the incident, as the person, naming the agent", async () => {
    const { ask, responder, admin, incidentId, lastEvent } = await setup();
    const { id } = await ask();
    await decideApproval(responder, { approvalId: id, decision: "approved" });
    const incident = await getIncident(admin, { incidentId });
    expect(incident.status).toBe("resolved");
    expect(incident.resolvedAt).not.toBeNull();
    expect(await lastEvent()).toMatchObject({
      body: "Status changed from mitigated to resolved, as Claude Code asked.",
      createdById: responder.id,
      createdByType: "human",
    });
    // Approved, not superseded by the change it made itself.
    expect(await latestApproval(admin, { incidentId })).toMatchObject({
      status: "approved",
      decidedByName: "Bo",
    });
  });

  it("approving a reopen puts it back to investigating", async () => {
    const { ask, admin, statusNow } = await setup("resolved");
    const { id } = await ask();
    await decideApproval(admin, { approvalId: id, decision: "approved" });
    expect(await statusNow()).toBe("investigating");
  });

  it("rejecting changes nothing, and the agent can read why", async () => {
    const { ask, admin, agent, incidentId, statusNow } = await setup();
    const { id } = await ask();
    await decideApproval(admin, {
      approvalId: id,
      decision: "rejected",
      note: " Watch it overnight. ",
    });
    expect(await statusNow()).toBe("mitigated");
    expect(await latestApproval(agent, { incidentId })).toMatchObject({
      status: "rejected",
      decisionNote: "Watch it overnight.",
    });
    // It may ask again when there is more to say.
    expect((await ask()).id).not.toBe(id);
  });

  it("two people at once: one decision counts, the other is told whose", async () => {
    const { ask, admin, responder, incidentId } = await setup();
    const { id } = await ask();
    const results = await Promise.allSettled([
      decideApproval(admin, { approvalId: id, decision: "approved" }),
      decideApproval(responder, { approvalId: id, decision: "approved" }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    const lost = results.find((r) => r.status === "rejected");
    expect(lost?.reason).toBeInstanceOf(Conflict);
    expect(lost?.reason.message).toMatch(/^(Ana|Bo) already approved/);
    const changes = (await listTimelineEvents(admin, { incidentId })).filter(
      (event) => event.body.includes("to resolved"),
    );
    expect(changes).toHaveLength(1);
  });

  it("viewers and agents cannot; another workspace's request is NotFound", async () => {
    const { ask, viewer, agent, statusNow } = await setup();
    const { admin: stranger } = await setup();
    const { id: approvalId } = await ask();
    const decision = "approved";
    for (const actor of [viewer, agent]) {
      await expect(
        decideApproval(actor, { approvalId, decision }),
      ).rejects.toThrow(Forbidden);
    }
    await expect(
      decideApproval(stranger, { approvalId, decision }),
    ).rejects.toThrow(NotFound);
    await expect(
      decideApproval(stranger, { approvalId: randomUUIDv7(), decision }),
    ).rejects.toThrow(NotFound);
    expect(await statusNow()).toBe("mitigated");
  });

  it("if the change fails, the request still waits", async () => {
    const { ask, admin, incidentId, statusNow } = await setup();
    const { id } = await ask();
    // A decision and its change share a transaction: undone together.
    await expect(
      getDb().transaction(async (tx) => {
        await approvalsData.decide(
          tx,
          admin.workspaceId,
          id,
          "approved",
          admin.id,
          undefined,
        );
        throw new Error("the change failed");
      }),
    ).rejects.toThrow("the change failed");
    expect(await listPendingApprovals(admin, { incidentId })).toHaveLength(1);
    expect(await statusNow()).toBe("mitigated");
  });
});

describe("when the incident changes while a request waits", () => {
  it("resolving by hand closes it, and it can't be approved after a reopen", async () => {
    const { ask, admin, incidentId, statusNow } = await setup();
    const { id } = await ask();
    await updateIncident(admin, { incidentId, status: "resolved" });
    expect(await latestApproval(admin, { incidentId })).toMatchObject({
      status: "superseded",
      decidedByName: null,
    });
    await updateIncident(admin, { incidentId, status: "investigating" });
    await expect(
      decideApproval(admin, { approvalId: id, decision: "approved" }),
    ).rejects.toThrow(/out of date/);
    expect(await statusNow()).toBe("investigating");
  });

  it("a move between open statuses leaves it waiting", async () => {
    const { ask, admin, incidentId, statusNow } = await setup();
    const { id } = await ask();
    await updateIncident(admin, { incidentId, status: "identified" });
    await decideApproval(admin, { approvalId: id, decision: "approved" });
    expect(await statusNow()).toBe("resolved");
  });

  it("resolving by hand and approving at once: resolved once, whoever is first", async () => {
    const { ask, admin, responder, incidentId } = await setup();
    const { id } = await ask();
    await Promise.allSettled([
      updateIncident(admin, { incidentId, status: "resolved" }),
      decideApproval(responder, { approvalId: id, decision: "approved" }),
    ]);
    const changes = (await listTimelineEvents(admin, { incidentId })).filter(
      (event) => event.body.includes("to resolved"),
    );
    expect(changes).toHaveLength(1);
    expect(await listPendingApprovals(admin, { incidentId })).toEqual([]);
  });

  it("one that no longer fits (left by an older release) is closed, not acted on", async () => {
    const { ask, admin, incidentId } = await setup();
    const { id } = await ask();
    await updateIncident(admin, { incidentId, status: "resolved" });
    // As if the release that resolved it did not know about requests.
    await getDb()
      .update(approvals)
      .set({ status: "pending", decidedAt: null })
      .where(eq(approvals.id, id));
    await expect(
      decideApproval(admin, { approvalId: id, decision: "approved" }),
    ).rejects.toThrow(/out of date/);
    expect(await listPendingApprovals(admin, { incidentId })).toEqual([]);
  });

  it("deleting the incident deletes it", async () => {
    const { ask, admin, incidentId } = await setup();
    const { id } = await ask();
    await deleteIncident(admin, { incidentId });
    await expect(
      decideApproval(admin, { approvalId: id, decision: "approved" }),
    ).rejects.toThrow(NotFound);
  });
});

describe("the lists", () => {
  it("show what waits and what was decided, only of this workspace", async () => {
    const { ask, admin, viewer } = await setup();
    const { admin: stranger } = await setup();
    const first = await ask();
    await decideApproval(admin, { approvalId: first.id, decision: "rejected" });
    const second = await ask();
    // A viewer reads them too.
    const { pending, decided, total } = await listApprovals(viewer);
    expect(pending.map((a) => a.id)).toEqual([second.id]);
    expect(decided.map((a) => a.id)).toEqual([first.id]);
    expect(total).toBe(1);
    expect(await listApprovals(stranger)).toEqual({
      pending: [],
      decided: [],
      total: 0,
    });
  });

  it("the overview counts a waiting request for people who can decide", async () => {
    const { ask, responder, viewer } = await setup();
    await ask();
    const mine = (await overview(responder)).waiting;
    expect(mine.approvals).toMatchObject([
      { action: "resolve_incident", agentName: "Claude Code" },
    ]);
    expect(mine.total).toBe(1);
    expect((await overview(viewer)).waiting.approvals).toEqual([]);
  });
});
