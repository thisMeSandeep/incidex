import { describe, expect, it } from "vitest";
import { Forbidden, NotFound, ValidationFailed } from "../src/errors";
import { createIncident, updateIncident } from "../src/incidents/service";
import {
  addTimelineEvent,
  deleteTimelineEvent,
  listTimelineEvents,
  updateTimelineEvent,
} from "../src/timeline-events/service";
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

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

async function fieldErrors(promise: Promise<unknown>) {
  const error = await promise.catch((e) => e);
  expect(error).toBeInstanceOf(ValidationFailed);
  return (error as ValidationFailed).fieldErrors;
}

describe("adding timeline events", () => {
  it("a responder adds one; it lists with its author and no editor", async () => {
    const { responder, viewer, incidentId } = await setup();

    const event = await addTimelineEvent(responder, {
      incidentId,
      eventType: "detection",
      body: "  Alert: checkout 5xx above 5%  ",
    });

    expect(event).toMatchObject({
      incidentId,
      eventType: "detection",
      body: "Alert: checkout 5xx above 5%", // trimmed
      createdByType: "human",
      createdById: responder.id,
      createdByName: "Responder",
      updatedByType: null,
      updatedByName: null,
    });
    // No time given: now.
    expect(Date.now() - event.occurredAt.getTime()).toBeLessThan(5_000);
    expect(await listTimelineEvents(viewer, { incidentId })).toHaveLength(1);
  });

  it("lists in the order things happened, not the order they were typed", async () => {
    const { responder, incidentId } = await setup();
    for (const [body, ago] of [
      ["Rolled back", 5],
      ["Deploy 14:05", 60], // added later, happened first (before the incident started)
      ["Status page updated", 2],
    ] as const) {
      await addTimelineEvent(responder, {
        incidentId,
        eventType: "action",
        body,
        occurredAt: minutesAgo(ago).toISOString(),
      });
    }
    const events = await listTimelineEvents(responder, { incidentId });
    expect(events.map((e) => e.body)).toEqual([
      "Deploy 14:05",
      "Rolled back",
      "Status page updated",
    ]);
  });

  it("events at the same instant keep a stable order", async () => {
    const { responder, incidentId } = await setup();
    const at = minutesAgo(1).toISOString();
    for (const body of ["a", "b", "c"]) {
      await addTimelineEvent(responder, {
        incidentId,
        eventType: "action",
        body,
        occurredAt: at,
      });
    }
    const first = await listTimelineEvents(responder, { incidentId });
    const second = await listTimelineEvents(responder, { incidentId });
    // Ties are broken by id, so every read returns the same order.
    expect(first.map((e) => e.id)).toEqual(second.map((e) => e.id));
    expect(first.map((e) => e.id)).toEqual(first.map((e) => e.id).sort());
  });

  it("refuses bad input with one message per field", async () => {
    const { responder, incidentId } = await setup();
    const errors = await fieldErrors(
      addTimelineEvent(responder, {
        incidentId,
        eventType: "rumour",
        body: "   ",
        occurredAt: "not a time",
      }),
    );
    expect(Object.keys(errors).sort()).toEqual([
      "body",
      "eventType",
      "occurredAt",
    ]);

    expect(
      await fieldErrors(
        addTimelineEvent(responder, {
          incidentId,
          eventType: "action",
          body: "x".repeat(5_001),
        }),
      ),
    ).toHaveProperty("body");
  });

  it("refuses a time in the future, beyond a minute of clock skew", async () => {
    const { responder, incidentId } = await setup();
    const inFuture = new Date(Date.now() + 5 * 60_000).toISOString();
    expect(
      await fieldErrors(
        addTimelineEvent(responder, {
          incidentId,
          eventType: "action",
          body: "x",
          occurredAt: inFuture,
        }),
      ),
    ).toHaveProperty("occurredAt");

    const slightlyAhead = new Date(Date.now() + 20_000).toISOString();
    await expect(
      addTimelineEvent(responder, {
        incidentId,
        eventType: "action",
        body: "x",
        occurredAt: slightlyAhead,
      }),
    ).resolves.toBeDefined();
  });

  it("stores one kind of line break, whatever the client sent", async () => {
    const { responder, incidentId } = await setup();
    const event = await addTimelineEvent(responder, {
      incidentId,
      eventType: "communication",
      body: "line 1\r\nline 2",
    });
    expect(event.body).toBe("line 1\nline 2");
  });

  it("can be added to a resolved incident (corrections for the postmortem)", async () => {
    const { responder, incidentId } = await setup();
    await updateIncident(responder, { incidentId, status: "resolved" });
    await expect(
      addTimelineEvent(responder, {
        incidentId,
        eventType: "action",
        body: "Forgot: we also restarted the cache",
      }),
    ).resolves.toBeDefined();
  });

  it("a viewer cannot add; another workspace's or an unknown incident is NotFound", async () => {
    const { viewer, incidentId } = await setup();
    await expect(
      addTimelineEvent(viewer, { incidentId, eventType: "action", body: "x" }),
    ).rejects.toBeInstanceOf(Forbidden);

    const outsider = await makeWorkspace(await makeUser("Outsider"));
    await expect(
      addTimelineEvent(outsider.actor, {
        incidentId,
        eventType: "action",
        body: "x",
      }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      listTimelineEvents(outsider.actor, { incidentId }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      listTimelineEvents(outsider.actor, { incidentId: "not-an-id" }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});

describe("editing timeline events", () => {
  it("changes only the fields given and records the editor", async () => {
    const { responder, admin, incidentId } = await setup();
    const event = await addTimelineEvent(responder, {
      incidentId,
      eventType: "action",
      body: "Restarted pods",
    });

    const edited = await updateTimelineEvent(admin, {
      timelineEventId: event.id,
      eventType: "communication",
    });
    expect(edited).toMatchObject({
      eventType: "communication",
      body: "Restarted pods", // untouched
      createdByName: "Responder", // the author stays
      updatedByType: "human",
      updatedById: admin.id,
      updatedByName: "Admin",
    });
  });

  it("two people correcting different fields at once both keep their change", async () => {
    const { responder, admin, incidentId } = await setup();
    const { id } = await addTimelineEvent(responder, {
      incidentId,
      eventType: "action",
      body: "Restartd pods",
    });
    const earlier = minutesAgo(10);
    await Promise.all([
      updateTimelineEvent(responder, {
        timelineEventId: id,
        body: "Restarted pods",
      }),
      updateTimelineEvent(admin, {
        timelineEventId: id,
        occurredAt: earlier.toISOString(),
      }),
    ]);
    const [event] = await listTimelineEvents(admin, { incidentId });
    expect(event?.body).toBe("Restarted pods");
    expect(event?.occurredAt.getTime()).toBe(earlier.getTime());
  });

  it("refuses an empty change, a viewer, and another workspace", async () => {
    const { responder, viewer, incidentId } = await setup();
    const { id } = await addTimelineEvent(responder, {
      incidentId,
      eventType: "action",
      body: "x",
    });

    expect(
      await fieldErrors(
        updateTimelineEvent(responder, { timelineEventId: id }),
      ),
    ).toEqual({ form: "Nothing to change" });
    // A blank time in an edit form means "unchanged", not "now".
    expect(
      await fieldErrors(
        updateTimelineEvent(responder, { timelineEventId: id, occurredAt: "" }),
      ),
    ).toEqual({ form: "Nothing to change" });
    await expect(
      updateTimelineEvent(viewer, { timelineEventId: id, body: "y" }),
    ).rejects.toBeInstanceOf(Forbidden);

    const outsider = await makeWorkspace(await makeUser("Outsider"));
    await expect(
      updateTimelineEvent(outsider.actor, { timelineEventId: id, body: "y" }),
    ).rejects.toBeInstanceOf(NotFound);
  });
});

describe("deleting timeline events", () => {
  it("a person deletes one; deleting or editing it again is NotFound", async () => {
    const { responder, incidentId } = await setup();
    const { id } = await addTimelineEvent(responder, {
      incidentId,
      eventType: "action",
      body: "Wrong incident",
    });

    await deleteTimelineEvent(responder, { timelineEventId: id });
    expect(await listTimelineEvents(responder, { incidentId })).toEqual([]);

    await expect(
      deleteTimelineEvent(responder, { timelineEventId: id }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      updateTimelineEvent(responder, { timelineEventId: id, body: "y" }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  it("a viewer cannot delete; another workspace's event is NotFound", async () => {
    const { responder, viewer, incidentId } = await setup();
    const { id } = await addTimelineEvent(responder, {
      incidentId,
      eventType: "action",
      body: "x",
    });
    await expect(
      deleteTimelineEvent(viewer, { timelineEventId: id }),
    ).rejects.toBeInstanceOf(Forbidden);

    const outsider = await makeWorkspace(await makeUser("Outsider"));
    await expect(
      deleteTimelineEvent(outsider.actor, { timelineEventId: id }),
    ).rejects.toBeInstanceOf(NotFound);
    expect(await listTimelineEvents(responder, { incidentId })).toHaveLength(1);
  });
});

describe("agents and the timeline", () => {
  it("an agent adds events, shown with its name and type", async () => {
    const { agent, viewer, incidentId } = await setup();
    await addTimelineEvent(agent, {
      incidentId,
      eventType: "finding",
      body: "Connection pool exhausted in checkout-api logs",
    });
    const [event] = await listTimelineEvents(viewer, { incidentId });
    expect(event).toMatchObject({
      createdByType: "agent",
      createdById: agent.id,
      createdByName: "Claude Code",
    });
  });

  it("an agent edits its own event; a person can correct it, and both are recorded", async () => {
    const { agent, responder, incidentId } = await setup();
    const { id } = await addTimelineEvent(agent, {
      incidentId,
      eventType: "finding",
      body: "Pool exhausted",
    });

    expect(
      await updateTimelineEvent(agent, {
        timelineEventId: id,
        body: "Pool size 10 exhausted",
      }),
    ).toMatchObject({ updatedByType: "agent", updatedByName: "Claude Code" });

    expect(
      await updateTimelineEvent(responder, {
        timelineEventId: id,
        body: "Pool size 10 exhausted at 14:07",
      }),
    ).toMatchObject({
      createdByType: "agent", // still the agent's event
      updatedByType: "human",
      updatedByName: "Responder",
    });
  });

  it("an agent cannot edit a person's event or another agent's", async () => {
    const { workspace, admin, agent, responder, incidentId } = await setup();
    const { actor: otherAgent } = await makeAgent(workspace, admin.id, "Other");
    const byPerson = await addTimelineEvent(responder, {
      incidentId,
      eventType: "action",
      body: "Rolled back",
    });
    const byOther = await addTimelineEvent(otherAgent, {
      incidentId,
      eventType: "action",
      body: "Scaled up",
    });

    for (const { id } of [byPerson, byOther]) {
      await expect(
        updateTimelineEvent(agent, { timelineEventId: id, body: "changed" }),
      ).rejects.toBeInstanceOf(Forbidden);
    }
    const bodies = (await listTimelineEvents(responder, { incidentId })).map(
      (e) => e.body,
    );
    expect(bodies).toEqual(["Rolled back", "Scaled up"]);
  });

  it("an agent cannot delete, not even its own event", async () => {
    const { agent, responder, incidentId } = await setup();
    const own = await addTimelineEvent(agent, {
      incidentId,
      eventType: "action",
      body: "Restarted pods",
    });
    const persons = await addTimelineEvent(responder, {
      incidentId,
      eventType: "action",
      body: "Rolled back",
    });

    for (const { id } of [own, persons]) {
      const error = await deleteTimelineEvent(agent, {
        timelineEventId: id,
      }).catch((e) => e);
      expect(error).toBeInstanceOf(Forbidden);
      // The message tells the agent what to do instead.
      expect((error as Error).message).toMatch(/Edit your own entry/);
    }
    expect(await listTimelineEvents(responder, { incidentId })).toHaveLength(2);
  });

  it("an agent with read-only scope (viewer role) cannot add", async () => {
    const { workspace, admin, incidentId } = await setup();
    const { actor: reader } = await makeAgent(
      workspace,
      admin.id,
      "Reader",
      "viewer",
    );
    await expect(
      addTimelineEvent(reader, { incidentId, eventType: "action", body: "x" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(listTimelineEvents(reader, { incidentId })).resolves.toEqual(
      [],
    );
  });
});
