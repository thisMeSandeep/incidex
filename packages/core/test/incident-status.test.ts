// Every status move, allowed and refused, for people and for agents (docs/06-data-model.md
// §3.1). The expected results are written out here, not read from STATUS_TRANSITIONS, so a
// mistake in that table cannot make its own tests pass.
import { incidents } from "@incidex/db";
import { type IncidentStatus, statusChoices } from "@incidex/shared";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Actor } from "../src/actor";
import { getDb } from "../src/db";
import { Conflict, Forbidden } from "../src/errors";
import {
  createIncident,
  getIncident,
  updateIncident,
} from "../src/incidents/service";
import { listTimelineEvents } from "../src/timeline-events/service";
import {
  addMember,
  makeAgent,
  makeUser,
  makeWorkspace,
  stillPendingAfter,
} from "./helpers";

type Outcome = "ok" | "conflict" | "forbidden";
const S: IncidentStatus[] = [
  "investigating",
  "identified",
  "mitigated",
  "resolved",
];

// Rows: from. Columns: to, in the order of S. "ok" on the diagonal: the same status is a no-op.
const PERSON: Record<IncidentStatus, Outcome[]> = {
  investigating: ["ok", "ok", "ok", "ok"],
  identified: ["ok", "ok", "ok", "ok"],
  mitigated: ["ok", "ok", "ok", "ok"],
  resolved: ["ok", "conflict", "conflict", "ok"], // reopen only as investigating
};
const AGENT: Record<IncidentStatus, Outcome[]> = {
  investigating: ["ok", "ok", "ok", "forbidden"], // never resolves
  identified: ["ok", "ok", "ok", "forbidden"],
  mitigated: ["ok", "ok", "ok", "forbidden"],
  resolved: ["forbidden", "forbidden", "forbidden", "ok"], // never reopens; resending is a no-op
};

async function setup() {
  const adminUser = await makeUser("Admin");
  const { actor: admin, workspace } = await makeWorkspace(adminUser);
  const { actor: responder } = await addMember(
    workspace,
    "Responder",
    "responder",
  );
  const { actor: agent } = await makeAgent(workspace, admin.id, "Claude Code");
  return { workspace, admin, responder, agent };
}

/** An incident already in `status`, put there by an admin (every status is one move away). */
async function incidentIn(admin: Actor, status: IncidentStatus) {
  const { id } = await createIncident(admin, {
    title: "Checkout 500s",
    severity: "SEV2",
  });
  if (status !== "investigating")
    await updateIncident(admin, { incidentId: id, status });
  return id;
}

const statusEvents = async (actor: Actor, incidentId: string) =>
  (await listTimelineEvents(actor, { incidentId })).filter((e) =>
    e.body.startsWith("Status changed"),
  );

async function expectOutcome(
  actor: Actor,
  admin: Actor,
  from: IncidentStatus,
  to: IncidentStatus,
  outcome: Outcome,
) {
  const incidentId = await incidentIn(admin, from);
  const eventsBefore = (await statusEvents(admin, incidentId)).length;
  const call = updateIncident(actor, { incidentId, status: to });

  if (outcome === "ok") {
    const incident = await call;
    expect(incident.status).toBe(to);
    expect(incident.resolvedAt === null).toBe(to !== "resolved");
    const events = await statusEvents(admin, incidentId);
    if (from === to) {
      expect(events).toHaveLength(eventsBefore); // a no-op writes nothing
    } else {
      expect(events).toHaveLength(eventsBefore + 1);
      expect(events.at(-1)).toMatchObject({
        eventType: "action",
        body: `Status changed from ${from} to ${to}.`,
        createdById: actor.id,
        createdByType: actor.type,
      });
    }
    return;
  }

  await expect(call).rejects.toBeInstanceOf(
    outcome === "conflict" ? Conflict : Forbidden,
  );
  // Refused means nothing changed: same status, no new event.
  expect((await getIncident(admin, { incidentId })).status).toBe(from);
  expect(await statusEvents(admin, incidentId)).toHaveLength(eventsBefore);
}

describe("status transitions for people (admin or responder)", () => {
  for (const from of S) {
    S.forEach((to, i) => {
      const outcome = PERSON[from][i] as Outcome;
      it(`${from} → ${to}: ${outcome}`, async () => {
        const { admin, responder } = await setup();
        await expectOutcome(responder, admin, from, to, outcome);
      });
    });
  }
});

describe("status transitions for agents", () => {
  for (const from of S) {
    S.forEach((to, i) => {
      const outcome = AGENT[from][i] as Outcome;
      it(`${from} → ${to}: ${outcome}`, async () => {
        const { admin, agent } = await setup();
        await expectOutcome(agent, admin, from, to, outcome);
      });
    });
  }
});

describe("status rules around the edges", () => {
  it("the messages say what to do instead", async () => {
    const { admin, agent } = await setup();
    const open = await incidentIn(admin, "mitigated");
    await expect(
      updateIncident(agent, { incidentId: open, status: "resolved" }),
    ).rejects.toThrow(/Set the status to mitigated and ask a person/);

    const resolved = await incidentIn(admin, "resolved");
    await expect(
      updateIncident(admin, { incidentId: resolved, status: "mitigated" }),
    ).rejects.toThrow(/reopen it as investigating first/);
    await expect(
      updateIncident(agent, { incidentId: resolved, status: "investigating" }),
    ).rejects.toThrow(/ask a person to reopen it/);
  });

  it("a refused status refuses the whole call: other fields in it are not saved", async () => {
    const { admin, agent } = await setup();
    const incidentId = await incidentIn(admin, "mitigated");
    await expect(
      updateIncident(agent, {
        incidentId,
        title: "Renamed by agent",
        status: "resolved",
      }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect((await getIncident(admin, { incidentId })).title).toBe(
      "Checkout 500s",
    );
  });

  it("a status change waits for one in progress, then is judged against the new status", async () => {
    const { admin, responder } = await setup();
    const incidentId = await incidentIn(admin, "mitigated");

    // Ana resolves (held uncommitted); Bo, whose page still shows "mitigated", picks
    // "identified". Without the row lock Bo would read "mitigated", and overwrite the resolve.
    let resolvedRow!: () => void;
    const rowUpdated = new Promise<void>((r) => {
      resolvedRow = r;
    });
    let release!: () => void;
    const released = new Promise<void>((r) => {
      release = r;
    });
    const resolving = getDb().transaction(async (tx) => {
      await tx
        .update(incidents)
        .set({ status: "resolved", resolvedAt: new Date() })
        .where(eq(incidents.id, incidentId));
      resolvedRow();
      await released;
    });
    await rowUpdated;

    const bo = updateIncident(responder, { incidentId, status: "identified" });
    expect(await stillPendingAfter(bo)).toBe(true);

    release();
    await resolving;
    await expect(bo).rejects.toBeInstanceOf(Conflict);
    expect((await getIncident(admin, { incidentId })).status).toBe("resolved");
  });

  it("other fields without a status are not affected by the status rules", async () => {
    const { admin, agent } = await setup();
    const incidentId = await incidentIn(admin, "resolved");
    // An agent may still correct the description of a resolved incident (step 7.1 revisits
    // agents editing people's text).
    await expect(
      updateIncident(agent, {
        incidentId,
        description: "Root cause: pool size",
      }),
    ).resolves.toMatchObject({ status: "resolved" });
  });

  it("statusChoices offers the current status and the allowed moves, in lifecycle order", () => {
    expect(statusChoices("mitigated")).toEqual(S);
    expect(statusChoices("resolved")).toEqual(["investigating", "resolved"]);
  });
});
