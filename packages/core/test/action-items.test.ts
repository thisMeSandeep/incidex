import { describe, expect, it } from "vitest";
import {
  createActionItem,
  deleteActionItem,
  listActionItems,
  setActionItemDone,
  updateActionItem,
} from "../src/action-items/service";
import { Forbidden, NotFound, ValidationFailed } from "../src/errors";
import { createIncident, updateIncident } from "../src/incidents/service";
import { changeMemberRole, removeMember } from "../src/members/service";
import {
  addMember,
  holdDemotion,
  makeAgent,
  makeUser,
  makeWorkspace,
  stillPendingAfter,
} from "./helpers";

/** A workspace with one member of each role and one open incident. */
async function setup() {
  const adminUser = await makeUser("Admin");
  const { actor: admin, workspace } = await makeWorkspace(adminUser);
  const { actor: responder } = await addMember(
    workspace,
    "Responder",
    "responder",
  );
  const { actor: viewer } = await addMember(workspace, "Viewer", "viewer");
  const incident = await createIncident(responder, {
    title: "Checkout returns 500",
    severity: "SEV2",
  });
  return { workspace, admin, responder, viewer, incidentId: incident.id };
}

async function fieldErrors(promise: Promise<unknown>) {
  const error = await promise.catch((e) => e);
  expect(error).toBeInstanceOf(ValidationFailed);
  return (error as ValidationFailed).fieldErrors;
}

describe("creating action items", () => {
  it("a responder adds one with an owner and a due date; it lists with the owner's name", async () => {
    const { responder, admin, viewer, incidentId } = await setup();

    const item = await createActionItem(responder, {
      incidentId,
      title: "  Add an alert on checkout errors  ",
      ownerId: admin.id,
      dueDate: "2026-12-01",
    });

    expect(item).toMatchObject({
      incidentId,
      title: "Add an alert on checkout errors",
      ownerId: admin.id,
      ownerName: "Admin",
      dueDate: "2026-12-01",
      doneAt: null,
    });
    // Everyone in the workspace can read them.
    expect(await listActionItems(viewer, { incidentId })).toEqual([item]);
  });

  it("owner and due date are optional; blank form fields mean none", async () => {
    const { responder, incidentId } = await setup();
    const item = await createActionItem(responder, {
      incidentId,
      title: "Write the postmortem",
      ownerId: "",
      dueDate: "",
    });
    expect(item).toMatchObject({ ownerId: null, dueDate: null });
  });

  it("lists items in the order they were added", async () => {
    const { responder, incidentId } = await setup();
    const titles = ["First", "Second", "Third", "Fourth"];
    for (const title of titles) {
      await createActionItem(responder, { incidentId, title });
    }
    const listed = await listActionItems(responder, { incidentId });
    expect(listed.map((i) => i.title)).toEqual(titles);
  });

  it("can be added to a resolved incident (follow-up work)", async () => {
    const { responder, incidentId } = await setup();
    await updateIncident(responder, { incidentId, status: "resolved" });
    await expect(
      createActionItem(responder, { incidentId, title: "Add a runbook" }),
    ).resolves.toMatchObject({ title: "Add a runbook" });
  });

  it("refuses viewers", async () => {
    const { viewer, incidentId } = await setup();
    await expect(
      createActionItem(viewer, { incidentId, title: "x" }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("an agent adds one for a person; an agent cannot own one", async () => {
    const { workspace, admin, responder, incidentId } = await setup();
    const { actor: agent } = await makeAgent(workspace, admin.id);

    await expect(
      createActionItem(agent, {
        incidentId,
        title: "Add a disk alert",
        ownerId: responder.id,
      }),
    ).resolves.toMatchObject({
      title: "Add a disk alert",
      ownerId: responder.id,
    });

    expect(
      await fieldErrors(
        createActionItem(responder, {
          incidentId,
          title: "x",
          ownerId: agent.id,
        }),
      ),
    ).toHaveProperty("ownerId");
  });

  it("another workspace's incident, or an unknown one, is NotFound", async () => {
    const { incidentId } = await setup();
    const outsider = await makeWorkspace(await makeUser("Outsider"));
    await expect(
      createActionItem(outsider.actor, { incidentId, title: "x" }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      listActionItems(outsider.actor, { incidentId }),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      listActionItems(outsider.actor, { incidentId: "not-an-id" }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  it("checks the title and the due date", async () => {
    const { responder, incidentId } = await setup();
    const errorsFor = (extra: Record<string, unknown>) =>
      fieldErrors(
        createActionItem(responder, { incidentId, title: "Valid", ...extra }),
      );

    for (const title of ["", "   ", "x".repeat(201)]) {
      expect(await errorsFor({ title })).toHaveProperty("title");
    }
    // Impossible days, typos in the year, and other formats.
    for (const dueDate of [
      "2026-02-30",
      "2026-02-29",
      "0226-11-19",
      "2266-11-19",
      "19/11/2026",
      "tomorrow",
    ]) {
      expect(await errorsFor({ dueDate }), dueDate).toHaveProperty("dueDate");
    }
    // A leap day that exists, and a date in the past (backfilled follow-ups), are fine.
    for (const dueDate of ["2028-02-29", "2020-01-15"]) {
      await expect(
        createActionItem(responder, { incidentId, title: "ok", dueDate }),
      ).resolves.toMatchObject({ dueDate });
    }
  });
});

describe("action item owners", () => {
  it("must be a responder or admin of this workspace", async () => {
    const { responder, viewer, incidentId } = await setup();
    const outsider = await makeWorkspace(await makeUser("Foreign"));
    for (const ownerId of [
      viewer.id,
      outsider.actor.id,
      "0190f2c4-0000-7000-8000-000000000000",
    ]) {
      expect(
        await fieldErrors(
          createActionItem(responder, { incidentId, title: "x", ownerId }),
        ),
      ).toHaveProperty("ownerId");
    }
    expect(await listActionItems(responder, { incidentId })).toEqual([]);
  });

  it("are cleared when they leave the workspace or are demoted to viewer; the items stay", async () => {
    const { workspace, admin, responder, incidentId } = await setup();
    const { actor: second } = await addMember(workspace, "Second", "responder");
    await createActionItem(admin, {
      incidentId,
      title: "One",
      ownerId: second.id,
    });
    await createActionItem(admin, {
      incidentId,
      title: "Two",
      ownerId: responder.id,
    });

    await removeMember(admin, { userId: second.id });
    await changeMemberRole(admin, { userId: responder.id, role: "viewer" });

    const items = await listActionItems(admin, { incidentId });
    expect(items.map((i) => [i.title, i.ownerId])).toEqual([
      ["One", null],
      ["Two", null],
    ]);
  });

  it("an assignment waits for a demotion in progress, then refuses the new viewer", async () => {
    const { workspace, admin, responder, incidentId } = await setup();
    const item = await createActionItem(admin, { incidentId, title: "x" });

    const demotion = await holdDemotion(workspace.id, responder.id);
    const assignment = updateActionItem(admin, {
      actionItemId: item.id,
      ownerId: responder.id,
    });
    expect(await stillPendingAfter(assignment)).toBe(true);

    await demotion.commit();
    expect(await fieldErrors(assignment)).toHaveProperty("ownerId");
    const [after] = await listActionItems(admin, { incidentId });
    expect(after?.ownerId).toBeNull();
  });
});

describe("updating, completing and deleting", () => {
  it("changes only the fields given; null or blank clears owner and due date", async () => {
    const { responder, admin, incidentId } = await setup();
    const item = await createActionItem(responder, {
      incidentId,
      title: "Add an alert",
      ownerId: admin.id,
      dueDate: "2026-12-01",
    });

    const renamed = await updateActionItem(responder, {
      actionItemId: item.id,
      title: "Add a paging alert",
    });
    expect(renamed).toMatchObject({
      title: "Add a paging alert",
      ownerId: admin.id,
      dueDate: "2026-12-01",
    });

    const cleared = await updateActionItem(responder, {
      actionItemId: item.id,
      ownerId: null,
      dueDate: "",
    });
    expect(cleared).toMatchObject({ ownerId: null, dueDate: null });

    expect(
      await fieldErrors(updateActionItem(responder, { actionItemId: item.id })),
    ).toEqual({ form: "Nothing to change" });
  });

  it("marking done twice keeps the first done time; marking not done clears it", async () => {
    const { responder, incidentId } = await setup();
    const item = await createActionItem(responder, { incidentId, title: "x" });

    const done = await setActionItemDone(responder, {
      actionItemId: item.id,
      done: true,
    });
    expect(done.doneAt).toBeInstanceOf(Date);

    // A double click sends the same thing again: still done, same time (not toggled back).
    const again = await setActionItemDone(responder, {
      actionItemId: item.id,
      done: "true",
    });
    expect(again.doneAt).toEqual(done.doneAt);

    const reopened = await setActionItemDone(responder, {
      actionItemId: item.id,
      done: "false",
    });
    expect(reopened.doneAt).toBeNull();

    expect(
      await fieldErrors(
        setActionItemDone(responder, { actionItemId: item.id, done: "yes" }),
      ),
    ).toHaveProperty("done");
  });

  it("deletes once; a second delete is NotFound", async () => {
    const { responder, incidentId } = await setup();
    const item = await createActionItem(responder, { incidentId, title: "x" });
    await deleteActionItem(responder, { actionItemId: item.id });
    expect(await listActionItems(responder, { incidentId })).toEqual([]);
    await expect(
      deleteActionItem(responder, { actionItemId: item.id }),
    ).rejects.toBeInstanceOf(NotFound);
  });

  it("viewers can change nothing; other workspaces get NotFound", async () => {
    const { responder, viewer, incidentId } = await setup();
    const item = await createActionItem(responder, { incidentId, title: "x" });
    const actionItemId = item.id;

    for (const call of [
      () => updateActionItem(viewer, { actionItemId, title: "y" }),
      () => setActionItemDone(viewer, { actionItemId, done: true }),
      () => deleteActionItem(viewer, { actionItemId }),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(Forbidden);
    }

    const outsider = await makeWorkspace(await makeUser("Stranger"));
    for (const call of [
      () => updateActionItem(outsider.actor, { actionItemId, title: "y" }),
      () => setActionItemDone(outsider.actor, { actionItemId, done: true }),
      () => deleteActionItem(outsider.actor, { actionItemId }),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(NotFound);
    }

    const [unchanged] = await listActionItems(responder, { incidentId });
    expect(unchanged).toMatchObject({ title: "x", doneAt: null });
  });
});
