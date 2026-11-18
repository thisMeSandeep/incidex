import { describe, expect, it } from "vitest";
import { Conflict, NotFound, ValidationFailed } from "../src/errors";
import {
  createWorkspace,
  getWorkspaceContext,
  listMyWorkspaces,
} from "../src/services/workspaces";
import { makeUser, makeWorkspace } from "./helpers";

describe("createWorkspace", () => {
  it("makes the creator its admin", async () => {
    const ana = await makeUser("Ana");
    const ws = await createWorkspace(ana, { name: "Acme", slug: "Acme-Ops" });

    expect(ws.slug).toBe("acme-ops");
    expect(await listMyWorkspaces(ana)).toEqual([
      expect.objectContaining({ slug: "acme-ops", role: "admin" }),
    ]);
  });

  it("rejects a slug that is taken", async () => {
    const bo = await makeUser("Bo");
    await expect(
      createWorkspace(bo, { name: "Other", slug: "acme-ops" }),
    ).rejects.toMatchObject({ reason: "SLUG_TAKEN" });
  });

  it("rejects an invalid slug with a field message", async () => {
    const cy = await makeUser("Cy");
    const error = await createWorkspace(cy, { name: "X", slug: "a b" }).catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(ValidationFailed);
    expect(error.fieldErrors.slug).toMatch(/lowercase letters/);
  });

  it("refuses a second workspace for the same user (P1: one per user)", async () => {
    const dee = await makeUser("Dee");
    await makeWorkspace(dee);
    await expect(
      createWorkspace(dee, { name: "Second", slug: "dee-second" }),
    ).rejects.toBeInstanceOf(Conflict);
  });
});

describe("getWorkspaceContext", () => {
  it("builds the actor from the membership", async () => {
    const eve = await makeUser("Eve");
    const { actor, workspace } = await makeWorkspace(eve);
    expect(actor).toEqual({
      type: "human",
      id: eve.id,
      workspaceId: workspace.id,
      role: "admin",
    });
  });

  it("answers NotFound to a non-member, the same as for an unknown slug", async () => {
    const owner = await makeUser("Fay");
    const { workspace } = await makeWorkspace(owner);
    const stranger = await makeUser("Gus");

    await expect(
      getWorkspaceContext(stranger, workspace.slug),
    ).rejects.toBeInstanceOf(NotFound);
    await expect(
      getWorkspaceContext(stranger, "no-such-slug"),
    ).rejects.toBeInstanceOf(NotFound);
  });
});
