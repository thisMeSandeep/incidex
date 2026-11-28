import { describe, expect, it } from "vitest";
import { Forbidden, NotFound, ValidationFailed } from "../src/errors";
import {
  addFinding,
  deleteFinding,
  listFindings,
  updateFinding,
} from "../src/findings/service";
import { createIncident, updateIncident } from "../src/incidents/service";
import { addMember, makeAgent, makeUser, makeWorkspace } from "./helpers";

/** A workspace with one member of each role, an agent, and one open incident. */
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

const hypothesis = (incidentId: string, overrides = {}) => ({
  incidentId,
  kind: "hypothesis",
  statement: "Connection pool exhausted after the 14:05 deploy",
  confidence: "medium",
  ...overrides,
});

async function fieldErrors(promise: Promise<unknown>) {
  const error = await promise.catch((e) => e);
  expect(error).toBeInstanceOf(ValidationFailed);
  return (error as ValidationFailed).fieldErrors;
}

describe("adding findings", () => {
  it("a responder records a hypothesis; evidence defaults to empty", async () => {
    const { responder, viewer, incidentId } = await setup();
    const finding = await addFinding(
      responder,
      hypothesis(incidentId, { statement: "  Pool exhausted  " }),
    );
    expect(finding).toMatchObject({
      kind: "hypothesis",
      statement: "Pool exhausted",
      confidence: "medium",
      evidence: "",
      createdByType: "human",
      createdByName: "Responder",
      updatedByType: null,
    });
    expect(await listFindings(viewer, { incidentId })).toHaveLength(1);
  });

  it("keeps evidence with its line breaks normalized", async () => {
    const { responder, incidentId } = await setup();
    const finding = await addFinding(
      responder,
      hypothesis(incidentId, {
        evidence: "ERROR pool timeout\r\nERROR pool timeout",
      }),
    );
    expect(finding.evidence).toBe("ERROR pool timeout\nERROR pool timeout");
  });

  it("requires a kind, a statement and a confidence, with one message per field", async () => {
    const { responder, incidentId } = await setup();
    const errors = await fieldErrors(
      addFinding(responder, { incidentId, statement: " " }),
    );
    expect(Object.keys(errors).sort()).toEqual([
      "confidence",
      "kind",
      "statement",
    ]);

    // Numbers are not a confidence: the message lists the three words.
    const numeric = await fieldErrors(
      addFinding(responder, hypothesis(incidentId, { confidence: 0.8 })),
    );
    expect(numeric.confidence).toMatch(/low, medium, high/);

    expect(
      await fieldErrors(
        addFinding(
          responder,
          hypothesis(incidentId, { evidence: "x".repeat(20_001) }),
        ),
      ),
    ).toHaveProperty("evidence");
  });

  it("a viewer cannot add; another workspace's incident is NotFound; resolved is fine", async () => {
    const { responder, viewer, incidentId } = await setup();
    await expect(
      addFinding(viewer, hypothesis(incidentId)),
    ).rejects.toBeInstanceOf(Forbidden);

    const outsider = await makeWorkspace(await makeUser("Outsider"));
    await expect(
      addFinding(outsider.actor, hypothesis(incidentId)),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      listFindings(outsider.actor, { incidentId }),
    ).rejects.toBeInstanceOf(NotFound);

    await updateIncident(responder, { incidentId, status: "resolved" });
    await expect(
      addFinding(responder, hypothesis(incidentId, { kind: "root_cause" })),
    ).resolves.toMatchObject({ kind: "root_cause" });
  });
});

describe("editing and deleting findings", () => {
  it("a person confirms an agent's hypothesis as the root cause; author and editor both show", async () => {
    const { agent, responder, incidentId } = await setup();
    const { id } = await addFinding(agent, hypothesis(incidentId));

    const confirmed = await updateFinding(responder, {
      findingId: id,
      kind: "root_cause",
      confidence: "high",
      evidence: "Pool metrics: 10/10 in use from 14:06",
    });
    expect(confirmed).toMatchObject({
      kind: "root_cause",
      confidence: "high",
      statement: "Connection pool exhausted after the 14:05 deploy", // untouched
      createdByType: "agent",
      createdByName: "Claude Code",
      updatedByType: "human",
      updatedByName: "Responder",
    });

    // "" clears the evidence (it is optional), unlike a blank statement.
    expect(
      (await updateFinding(responder, { findingId: id, evidence: "" }))
        .evidence,
    ).toBe("");
    expect(
      await fieldErrors(
        updateFinding(responder, { findingId: id, statement: "" }),
      ),
    ).toHaveProperty("statement");
  });

  it("refuses an empty change, a viewer, and another workspace", async () => {
    const { responder, viewer, incidentId } = await setup();
    const { id } = await addFinding(responder, hypothesis(incidentId));

    expect(
      await fieldErrors(updateFinding(responder, { findingId: id })),
    ).toEqual({ form: "Nothing to change" });
    await expect(
      updateFinding(viewer, { findingId: id, confidence: "low" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      deleteFinding(viewer, { findingId: id }),
    ).rejects.toBeInstanceOf(Forbidden);

    const outsider = await makeWorkspace(await makeUser("Outsider"));
    await expect(
      updateFinding(outsider.actor, { findingId: id, confidence: "low" }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      deleteFinding(outsider.actor, { findingId: id }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  it("a person deletes one; doing it again, or editing it, is NotFound", async () => {
    const { responder, incidentId } = await setup();
    const { id } = await addFinding(responder, hypothesis(incidentId));

    await deleteFinding(responder, { findingId: id });
    expect(await listFindings(responder, { incidentId })).toEqual([]);
    await expect(
      deleteFinding(responder, { findingId: id }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      updateFinding(responder, { findingId: id, confidence: "low" }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});

describe("agents and findings", () => {
  it("an agent edits its own finding, but not a person's", async () => {
    const { agent, responder, incidentId } = await setup();
    const own = await addFinding(agent, hypothesis(incidentId));
    const persons = await addFinding(
      responder,
      hypothesis(incidentId, { statement: "DNS change at 14:00" }),
    );

    await expect(
      updateFinding(agent, { findingId: own.id, confidence: "high" }),
    ).resolves.toMatchObject({ confidence: "high", updatedByType: "agent" });
    await expect(
      updateFinding(agent, { findingId: persons.id, confidence: "low" }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("an agent cannot delete a finding, not even its own", async () => {
    const { agent, responder, incidentId } = await setup();
    const own = await addFinding(agent, hypothesis(incidentId));
    await expect(
      deleteFinding(agent, { findingId: own.id }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(await listFindings(responder, { incidentId })).toHaveLength(1);
  });

  it("an agent editing an unknown finding gets NotFound, not Forbidden", async () => {
    const { agent } = await setup();
    await expect(
      updateFinding(agent, {
        findingId: "0190f2c4-0000-7000-8000-000000000000",
        confidence: "low",
      }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
