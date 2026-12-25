import { incidents } from "@incidex/db";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Actor } from "../src/actor";
import { getDb } from "../src/db";
import { Forbidden, NotFound, ValidationFailed } from "../src/errors";
import {
  createIncident,
  deleteIncident,
  getIncident,
  listIncidents,
  listIncidentsPage,
  takeCommand,
  updateIncident,
} from "../src/incidents/service";
import { changeMemberRole, removeMember } from "../src/members/service";
import { getSolution, recordSolution } from "../src/solutions/service";
import {
  addTimelineEvent,
  listTimelineEvents,
} from "../src/timeline-events/service";
import {
  addMember,
  holdDemotion,
  makeAgent,
  makeUser,
  makeWorkspace,
  stillPendingAfter,
} from "./helpers";

/** A workspace with one member of each role. */
async function team() {
  const adminUser = await makeUser("Admin");
  const { actor: admin, workspace } = await makeWorkspace(adminUser);
  const { actor: responder, user: responderUser } = await addMember(
    workspace,
    "Responder",
    "responder",
  );
  const { actor: viewer } = await addMember(workspace, "Viewer", "viewer");
  return { workspace, admin, responder, responderUser, viewer };
}

const incident = (overrides: Record<string, unknown> = {}) => ({
  title: "Checkout returns 500",
  severity: "SEV2",
  ...overrides,
});

async function fieldErrors(promise: Promise<unknown>) {
  const error = await promise.catch((e) => e);
  expect(error).toBeInstanceOf(ValidationFailed);
  return (error as ValidationFailed).fieldErrors;
}

describe("createIncident", () => {
  it("a responder opens an incident: investigating, no commander, started now", async () => {
    const { responder, responderUser } = await team();
    const before = Date.now();

    const created = await createIncident(
      responder,
      incident({ title: "  Checkout returns 500  " }),
    );

    expect(created).toMatchObject({
      title: "Checkout returns 500", // trimmed
      description: "",
      severity: "SEV2",
      status: "investigating",
      commanderId: null,
      resolvedAt: null,
      createdByType: "human",
      createdById: responderUser.id,
      createdByName: "Responder",
    });
    expect(created.startedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
  });

  it("keeps a start time in the past (it began before it was recorded)", async () => {
    const { responder } = await team();
    const startedAt = new Date(Date.now() - 3 * 60 * 60 * 1000);
    const created = await createIncident(
      responder,
      incident({ startedAt: startedAt.toISOString() }),
    );
    expect(created.startedAt.getTime()).toBe(startedAt.getTime());
  });

  it("stores one kind of line break, whatever the client sent", async () => {
    const { responder } = await team();
    const created = await createIncident(
      responder,
      incident({ description: "line one\r\nline two\rline three\n" }),
    );
    expect(created.description).toBe("line one\nline two\nline three");
  });

  it("a viewer cannot open an incident", async () => {
    const { viewer } = await team();
    await expect(createIncident(viewer, incident())).rejects.toBeInstanceOf(
      Forbidden,
    );
  });

  it("refuses bad input with one message per field", async () => {
    const { responder } = await team();
    expect(await fieldErrors(createIncident(responder, {}))).toMatchObject({
      title: expect.any(String),
      severity: expect.any(String),
    });
    for (const title of ["", "   ", "x".repeat(201)]) {
      expect(
        await fieldErrors(createIncident(responder, incident({ title }))),
      ).toHaveProperty("title");
    }
    expect(
      await fieldErrors(
        createIncident(
          responder,
          incident({ description: "x".repeat(20_001) }),
        ),
      ),
    ).toHaveProperty("description");
    expect(
      await fieldErrors(
        createIncident(responder, incident({ severity: "SEV9" })),
      ),
    ).toHaveProperty("severity");
  });

  it("refuses a start time in the future, beyond a minute of clock skew", async () => {
    const { responder } = await team();
    const future = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    expect(
      await fieldErrors(
        createIncident(responder, incident({ startedAt: future })),
      ),
    ).toEqual({ startedAt: "Start time can't be in the future" });
    expect(
      await fieldErrors(
        createIncident(responder, incident({ startedAt: "yesterday-ish" })),
      ),
    ).toHaveProperty("startedAt");

    // A blank form field means "now", not an error.
    const created = await createIncident(
      responder,
      incident({ startedAt: "" }),
    );
    expect(created.startedAt).toBeInstanceOf(Date);
  });

  it("an agent opens an incident; people see it, with the agent as author", async () => {
    const { workspace, admin, viewer } = await team();
    const { agent, actor } = await makeAgent(
      workspace,
      admin.id,
      "Claude Code",
    );

    const created = await createIncident(actor, incident());
    expect(created).toMatchObject({
      createdByType: "agent",
      createdById: agent.id,
      createdByName: "Claude Code",
    });

    // Read by a human, in the list and on its own (an inner join on users would hide it).
    expect(await getIncident(viewer, { incidentId: created.id })).toMatchObject(
      { createdByType: "agent", createdByName: "Claude Code" },
    );
    const { items } = await listIncidents(viewer);
    expect(items.map((i) => i.id)).toContain(created.id);

    // Exactly one author column is set.
    const [row] = await getDb()
      .select({
        userId: incidents.createdByUserId,
        agentId: incidents.createdByAgentId,
      })
      .from(incidents)
      .where(sql`${incidents.id} = ${created.id}`);
    expect(row).toEqual({ userId: null, agentId: agent.id });
  });

  it("an agent whose scope maps to viewer cannot open one", async () => {
    const { workspace, admin } = await team();
    const { actor } = await makeAgent(workspace, admin.id, "Reader", "viewer");
    await expect(createIncident(actor, incident())).rejects.toBeInstanceOf(
      Forbidden,
    );
  });
});

describe("getIncident", () => {
  it("every role can read; other workspaces, unknown and malformed ids are NotFound", async () => {
    const { responder, viewer } = await team();
    const { id } = await createIncident(responder, incident());

    expect((await getIncident(viewer, { incidentId: id })).id).toBe(id);

    const outsider = await makeWorkspace(await makeUser("Outsider"));
    for (const [actor, input] of [
      [outsider.actor, { incidentId: id }],
      [viewer, { incidentId: "0190f2c4-0000-7000-8000-000000000000" }],
      [viewer, { incidentId: "not-a-uuid" }],
      [viewer, {}],
    ] as const) {
      await expect(getIncident(actor, input)).rejects.toBeInstanceOf(NotFound);
    }
  });
});

describe("listIncidents", () => {
  it("lists only this workspace's incidents, newest first", async () => {
    const { responder, viewer } = await team();
    const older = await createIncident(
      responder,
      incident({ startedAt: new Date(Date.now() - 60_000).toISOString() }),
    );
    const newer = await createIncident(responder, incident());
    const outsider = await makeWorkspace(await makeUser("Elsewhere"));
    await createIncident(outsider.actor, incident());

    const { items, nextCursor } = await listIncidents(viewer);
    expect(items.map((i) => i.id)).toEqual([newer.id, older.id]);
    expect(nextCursor).toBeNull();
  });

  it("filters by one or several statuses and severities", async () => {
    const { responder } = await team();
    await createIncident(responder, incident({ severity: "SEV1" }));
    const b = await createIncident(responder, incident({ severity: "SEV3" }));
    const c = await createIncident(responder, incident({ severity: "SEV3" }));
    await updateIncident(responder, { incidentId: c.id, status: "resolved" });

    const ids = async (input: unknown) =>
      (await listIncidents(responder, input)).items.map((i) => i.id).sort();

    expect(await ids({ severity: "SEV3" })).toEqual([b.id, c.id].sort());
    expect(await ids({ severity: ["SEV1", "SEV3"] })).toHaveLength(3);
    expect(await ids({ status: "resolved" })).toEqual([c.id]);
    expect(await ids({ status: ["investigating"], severity: "SEV3" })).toEqual([
      b.id,
    ]);
    expect(await ids({ status: "", severity: "" })).toHaveLength(3); // blank = no filter
    expect(
      await fieldErrors(listIncidents(responder, { status: "open" })),
    ).toHaveProperty("status");
  });

  it("searches title and description by word, ignoring word endings", async () => {
    const { responder } = await team();
    const db = await createIncident(
      responder,
      incident({ title: "Primary database failover" }),
    );
    const disk = await createIncident(
      responder,
      incident({
        title: "Payments slow",
        description: "Disk full on the staging replica",
      }),
    );

    const ids = async (q: string) =>
      (await listIncidents(responder, { q })).items.map((i) => i.id).sort();

    expect(await ids("databases")).toEqual([db.id]); // stemmed: databases ~ database
    expect(await ids("disk")).toEqual([disk.id]); // found in the description
    expect(await ids("kubernetes")).toEqual([]);
    expect(await ids('"disk full" -production')).toEqual([disk.id]);
  });

  it("odd search input never errors; stop words alone or blank search mean no search", async () => {
    const { responder } = await team();
    await createIncident(responder, incident());
    await createIncident(responder, incident());

    for (const q of ["the", "a an", "   ", ""]) {
      expect((await listIncidents(responder, { q })).items, q).toHaveLength(2);
    }
    for (const q of ["'); DROP TABLE incidents; --", '"""', "&|!:*()", "-"]) {
      await expect(listIncidents(responder, { q })).resolves.toBeDefined();
    }
    expect(
      await fieldErrors(listIncidents(responder, { q: "x".repeat(201) })),
    ).toHaveProperty("q");
  });

  it("pages through every incident exactly once, even with equal start times", async () => {
    const { responder } = await team();
    const sameStart = new Date(Date.now() - 60_000).toISOString();
    const created: string[] = [];
    for (let n = 0; n < 7; n++) {
      const { id } = await createIncident(
        responder,
        incident({ title: `Incident ${n}`, startedAt: sameStart }),
      );
      created.push(id);
    }

    const seen = await allPages(responder, 3);
    expect(seen.pages).toBe(3); // 3 + 3 + 1
    expect(seen.ids.sort()).toEqual(created.sort());
  });

  it("does not repeat a row whose start time has microseconds (more precise than a JS Date)", async () => {
    const { responder, workspace } = await team();
    // Written directly: core itself only stores millisecond times, but rows from seeds,
    // migrations or future SQL can have microseconds.
    await getDb()
      .insert(incidents)
      .values(
        ["10:00:00.123456", "10:00:00.123999", "10:00:00.123001"].map(
          (time, n) => ({
            workspaceId: workspace.id,
            title: `Precise ${n}`,
            severity: "SEV3" as const,
            startedAt: sql`${`2026-01-01 ${time}+00`}::timestamptz` as never,
            createdByUserId: responder.id,
          }),
        ),
      );

    const seen = await allPages(responder, 1);
    expect(seen.ids).toHaveLength(3);
    expect(new Set(seen.ids).size).toBe(3);
  });

  it("refuses a tampered cursor or an oversized page", async () => {
    const { responder } = await team();
    const bad = [
      "garbage",
      Buffer.from('["2026-13-45T99:00:00.000000Z","x"]').toString("base64url"),
      Buffer.from("[1,2]").toString("base64url"),
    ];
    for (const cursor of bad) {
      expect(
        await fieldErrors(listIncidents(responder, { cursor })),
      ).toHaveProperty("cursor");
    }
    expect(
      await fieldErrors(listIncidents(responder, { limit: 101 })),
    ).toHaveProperty("limit");
  });
});

describe("listIncidentsPage", () => {
  it("numbers the pages, counts what matches, and keeps to the workspace", async () => {
    const { responder } = await team();
    const other = await team();
    await createIncident(other.responder, incident());
    // Equal start times: the id decides, so no row is on two pages.
    const startedAt = new Date(Date.now() - 60_000).toISOString();
    for (let i = 0; i < 5; i++) {
      await createIncident(
        responder,
        incident({ startedAt, severity: i < 2 ? "SEV1" : "SEV3" }),
      );
    }
    const read = (input: object) => listIncidentsPage(responder, input);
    const pages = await Promise.all(
      [1, 2, 3].map((page) => read({ page, limit: 2 })),
    );
    expect(pages.map((p) => p.items.length)).toEqual([2, 2, 1]);
    expect(new Set(pages.flatMap((p) => p.items.map((i) => i.id))).size).toBe(
      5,
    );
    expect(pages[0]).toMatchObject({ total: 5, page: 1, pages: 3, limit: 2 });
    expect(await read({ severity: "SEV1", limit: 2 })).toMatchObject({
      total: 2,
      pages: 1,
    });
  });

  it("finds parts of words, the commander's name, and says where a description matches", async () => {
    const { responder } = await team();
    const { id } = await createIncident(
      responder,
      incident({
        title: "Checkout API returns 502",
        description: `${"Filler. ".repeat(20)}The pool is exhausted.`,
      }),
    );
    await createIncident(responder, incident({ title: "Disk 100% full" }));
    const find = async (q: string) =>
      (await listIncidentsPage(responder, { q })).items;
    expect((await find("chec")).map((i) => i.id)).toEqual([id]);
    expect((await find("API heck"))[0]?.excerpt).toBeNull();
    expect((await find("exhau"))[0]?.excerpt).toContain("pool is exhausted");
    expect(await find("%")).toHaveLength(1);
    expect(await find("checkout -api")).toHaveLength(0);
    expect(await find("chec disk")).toHaveLength(0);

    await takeCommand(responder, { incidentId: id });
    const [led] = await find("returns");
    const name = led?.commanderName ?? "";
    expect(name).not.toBe("");
    expect(
      (await find(name.slice(0, 3).toUpperCase())).map((i) => i.id),
    ).toContain(id);
    const by = async (commander: string) =>
      (await listIncidentsPage(responder, { commander })).items.length;
    expect([await by(responder.id), await by("none")]).toEqual([1, 1]);
  });

  it("sorts all rows, not only the page", async () => {
    const { responder } = await team();
    const hoursAgo = (h: number) =>
      new Date(Date.now() - h * 3_600_000).toISOString();
    await createIncident(
      responder,
      incident({ title: "b", severity: "SEV2", startedAt: hoursAgo(1) }),
    );
    await createIncident(
      responder,
      incident({ title: "C", severity: "SEV1", startedAt: hoursAgo(3) }),
    );
    const { id } = await createIncident(
      responder,
      incident({ title: "a", severity: "SEV4", startedAt: hoursAgo(2) }),
    );
    await takeCommand(responder, { incidentId: id });
    const first = async (sort: string, order: string) =>
      (await listIncidentsPage(responder, { sort, order, limit: 1 })).items[0]
        ?.title;
    expect(await first("started", "desc")).toBe("b");
    expect(await first("started", "asc")).toBe("C");
    expect(await first("title", "asc")).toBe("a");
    expect(await first("severity", "asc")).toBe("C");
    expect(await first("duration", "desc")).toBe("C");
    // Without a commander: last, both ways.
    expect(await first("commander", "asc")).toBe("a");
    expect(await first("commander", "desc")).toBe("a");
  });

  it("shows the last page instead of one past the end, also when nothing matches", async () => {
    const { responder } = await team();
    expect(await listIncidentsPage(responder, { page: 7 })).toMatchObject({
      items: [],
      total: 0,
      page: 1,
      pages: 1,
    });
    for (let i = 0; i < 3; i++) await createIncident(responder, incident());
    const last = await listIncidentsPage(responder, { page: 99, limit: 2 });
    expect(last).toMatchObject({ page: 2, pages: 2 });
    expect(last.items).toHaveLength(1);
    for (const input of [{ page: 0 }, { page: "x" }, { limit: 101 }]) {
      const errors = await fieldErrors(listIncidentsPage(responder, input));
      expect(Object.keys(errors)).toEqual(Object.keys(input));
    }
  });
});

async function allPages(actor: Actor, limit: number) {
  const ids: string[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const page: Awaited<ReturnType<typeof listIncidents>> = await listIncidents(
      actor,
      { limit, cursor: cursor ?? undefined },
    );
    ids.push(...page.items.map((i) => i.id));
    cursor = page.nextCursor;
    pages += 1;
  } while (cursor && pages < 20);
  return { ids, pages };
}

describe("updateIncident", () => {
  it("changes only the fields given", async () => {
    const { responder } = await team();
    const created = await createIncident(
      responder,
      incident({ description: "Started after deploy 412" }),
    );

    const updated = await updateIncident(responder, {
      incidentId: created.id,
      severity: "SEV1",
    });

    expect(updated).toMatchObject({
      severity: "SEV1",
      title: created.title,
      description: "Started after deploy 412",
      status: "investigating",
    });
    expect(updated.updatedAt.getTime()).toBeGreaterThan(
      created.updatedAt.getTime(),
    );
  });

  it("two people editing different fields at once both keep their change", async () => {
    const { responder, admin } = await team();
    const { id } = await createIncident(responder, incident());

    await Promise.all([
      updateIncident(responder, { incidentId: id, severity: "SEV1" }),
      updateIncident(admin, { incidentId: id, description: "Rolled back" }),
      updateIncident(admin, { incidentId: id, status: "identified" }),
    ]);

    expect(await getIncident(responder, { incidentId: id })).toMatchObject({
      severity: "SEV1",
      description: "Rolled back",
      status: "identified",
    });
  });

  it("resolving sets resolved_at once; resolving again keeps it; reopening clears it", async () => {
    const { responder } = await team();
    const { id } = await createIncident(responder, incident());

    const resolved = await updateIncident(responder, {
      incidentId: id,
      status: "resolved",
    });
    expect(resolved.resolvedAt).toBeInstanceOf(Date);

    const again = await updateIncident(responder, {
      incidentId: id,
      status: "resolved",
    });
    expect(again.resolvedAt).toEqual(resolved.resolvedAt);

    const reopened = await updateIncident(responder, {
      incidentId: id,
      status: "investigating",
    });
    expect(reopened.resolvedAt).toBeNull();
  });

  it("resolving right after a start time slightly in the future still works", async () => {
    const { responder } = await team();
    const { id, startedAt } = await createIncident(
      responder,
      incident({ startedAt: new Date(Date.now() + 30_000).toISOString() }),
    );
    const resolved = await updateIncident(responder, {
      incidentId: id,
      status: "resolved",
    });
    expect(resolved.resolvedAt?.getTime()).toBeGreaterThanOrEqual(
      startedAt.getTime(),
    );
  });

  it("refuses viewers, other workspaces, and empty or invalid changes", async () => {
    const { responder, viewer } = await team();
    const { id } = await createIncident(responder, incident());

    await expect(
      updateIncident(viewer, { incidentId: id, severity: "SEV1" }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      updateIncident(viewer, { incidentId: id, commanderId: viewer.id }),
    ).rejects.toBeInstanceOf(Forbidden);

    const outsider = await makeWorkspace(await makeUser("Stranger"));
    await expect(
      updateIncident(outsider.actor, { incidentId: id, severity: "SEV1" }),
    ).rejects.toBeInstanceOf(NotFound);

    expect(
      await fieldErrors(updateIncident(responder, { incidentId: id })),
    ).toEqual({ form: "Nothing to change" });
    expect(
      await fieldErrors(
        updateIncident(responder, { incidentId: id, status: "closed" }),
      ),
    ).toHaveProperty("status");
    expect(
      await fieldErrors(
        updateIncident(responder, { incidentId: id, title: " " }),
      ),
    ).toHaveProperty("title");
  });
});

describe("incident commander", () => {
  it("can be a responder or admin, can be removed, and shows by name", async () => {
    const { responder, admin } = await team();
    const { id } = await createIncident(responder, incident());

    const assigned = await updateIncident(responder, {
      incidentId: id,
      commanderId: admin.id,
    });
    expect(assigned).toMatchObject({
      commanderId: admin.id,
      commanderName: "Admin",
    });
    const listed = await listIncidents(responder);
    expect(listed.items[0]?.commanderName).toBe("Admin");

    // "" is what a form's "nobody" option sends.
    const cleared = await updateIncident(responder, {
      incidentId: id,
      commanderId: "",
    });
    expect(cleared.commanderId).toBeNull();
  });

  it("cannot be a viewer, a non-member, or someone from another workspace", async () => {
    const { responder, viewer } = await team();
    const { id } = await createIncident(responder, incident());
    const outsider = await makeWorkspace(await makeUser("Foreign"));

    for (const commanderId of [
      viewer.id,
      outsider.actor.id,
      "0190f2c4-0000-7000-8000-000000000000",
    ]) {
      expect(
        await fieldErrors(
          updateIncident(responder, { incidentId: id, commanderId }),
        ),
      ).toHaveProperty("commanderId");
    }
    expect(
      (await getIncident(responder, { incidentId: id })).commanderId,
    ).toBeNull();
  });

  it("cannot be an agent: agents are not members, whoever assigns them", async () => {
    const { workspace, admin, responder } = await team();
    const { actor: agent } = await makeAgent(workspace, admin.id);
    const { id } = await createIncident(responder, incident());

    for (const caller of [responder, agent]) {
      expect(
        await fieldErrors(
          updateIncident(caller, { incidentId: id, commanderId: agent.id }),
        ),
      ).toHaveProperty("commanderId");
    }
  });

  it("is cleared when they leave the workspace or are demoted to viewer", async () => {
    const { responder, admin, workspace } = await team();
    const { actor: second } = await addMember(workspace, "Second", "responder");
    const one = await createIncident(responder, incident());
    const two = await createIncident(responder, incident());
    await updateIncident(admin, { incidentId: one.id, commanderId: second.id });
    await updateIncident(admin, {
      incidentId: two.id,
      commanderId: responder.id,
    });

    await removeMember(admin, { userId: second.id });
    await changeMemberRole(admin, { userId: responder.id, role: "viewer" });

    for (const { id } of [one, two]) {
      expect(
        (await getIncident(admin, { incidentId: id })).commanderId,
      ).toBeNull();
    }
    // The incidents themselves stay.
    expect((await listIncidents(admin)).items).toHaveLength(2);
  });

  it("an assignment waits for a demotion in progress, then refuses the new viewer", async () => {
    // Without the share lock, the assignment would read the old role ("responder") and go
    // ahead, leaving a viewer in command once both commit.
    const { responder, admin, workspace } = await team();
    const { id } = await createIncident(admin, incident());

    const demotion = await holdDemotion(workspace.id, responder.id);
    const assignment = updateIncident(admin, {
      incidentId: id,
      commanderId: responder.id,
    });
    expect(await stillPendingAfter(assignment)).toBe(true);

    await demotion.commit();
    expect(await fieldErrors(assignment)).toHaveProperty("commanderId");
    expect(
      (await getIncident(admin, { incidentId: id })).commanderId,
    ).toBeNull();
  });
});

describe("deleteIncident", () => {
  it("an admin deletes it with what is on it; its solution stays", async () => {
    const { admin } = await team();
    const { id } = await createIncident(admin, incident());
    await addTimelineEvent(admin, {
      incidentId: id,
      eventType: "action",
      body: "Rolled back.",
    });
    const solution = await recordSolution(admin, {
      incidentId: id,
      title: "Roll back",
      symptoms: "500s",
      fix: "Roll back to v2.13.",
    });

    await deleteIncident(admin, { incidentId: id });

    await expect(getIncident(admin, { incidentId: id })).rejects.toThrow(
      NotFound,
    );
    await expect(listTimelineEvents(admin, { incidentId: id })).rejects.toThrow(
      NotFound,
    );
    expect(await getSolution(admin, { solutionId: solution.id })).toMatchObject(
      { title: "Roll back", incidentId: null },
    );
  });

  it("nobody else can: not a responder, a viewer or an agent", async () => {
    const { workspace, admin, responder, responderUser, viewer } = await team();
    const { actor: agent } = await makeAgent(workspace, responderUser.id);
    const { id } = await createIncident(admin, incident());
    for (const actor of [responder, viewer, agent]) {
      await expect(deleteIncident(actor, { incidentId: id })).rejects.toThrow(
        Forbidden,
      );
    }
    await expect(getIncident(admin, { incidentId: id })).resolves.toBeDefined();
  });

  it("another workspace's incident is NotFound, and two admins delete it once", async () => {
    const { admin } = await team();
    const { admin: stranger } = await team();
    const { id } = await createIncident(admin, incident());
    await expect(deleteIncident(stranger, { incidentId: id })).rejects.toThrow(
      NotFound,
    );
    const both = await Promise.allSettled([
      deleteIncident(admin, { incidentId: id }),
      deleteIncident(admin, { incidentId: id }),
    ]);
    expect(both.map((one) => one.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
  });
});
