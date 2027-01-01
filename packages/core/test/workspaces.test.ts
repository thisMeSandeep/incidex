import { describe, expect, it } from "vitest";
import { Conflict, NotFound, ValidationFailed } from "../src/errors";
import {
  createWorkspace,
  getWorkspaceContext,
  listMyWorkspaces,
} from "../src/workspaces/service";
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

  it("a user can have several, listed by name, and is admin of each", async () => {
    const dee = await makeUser("Dee");
    await createWorkspace(dee, { name: "Zeta", slug: "dee-zeta" });
    await createWorkspace(dee, { name: "Alpha", slug: "dee-alpha" });
    expect(await listMyWorkspaces(dee)).toEqual([
      expect.objectContaining({ slug: "dee-alpha", role: "admin" }),
      expect.objectContaining({ slug: "dee-zeta", role: "admin" }),
    ]);
  });

  it("sent twice, it is made once, and the second answer says it is theirs", async () => {
    const dot = await makeUser("Dot");
    const input = { name: "Night shift", slug: "dot-night" };
    const results = await Promise.allSettled([
      createWorkspace(dot, input),
      createWorkspace(dot, input),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    const refused = results.find((r) => r.status === "rejected");
    expect(refused?.reason).toBeInstanceOf(Conflict);
    expect(refused?.reason).toMatchObject({ reason: "SLUG_YOURS" });
    expect(await listMyWorkspaces(dot)).toHaveLength(1);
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
