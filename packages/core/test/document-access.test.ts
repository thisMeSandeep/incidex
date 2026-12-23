// Who may open a shared document (step 4.2): the token the web app signs, and the access check
// the realtime server runs at connect and every minute after.
import { createHmac, randomUUIDv7 } from "node:crypto";
import { sessions } from "@incidex/db";
import { documentName } from "@incidex/shared";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getDb } from "../src/db";
import {
  checkDocumentAccess,
  issueDocumentToken,
  postmortemState,
  readTokenFor,
  storeDocument,
} from "../src/documents/service";
import { readDocumentToken, signDocumentToken } from "../src/documents/token";
import {
  Forbidden,
  NotFound,
  Unauthenticated,
  ValidationFailed,
} from "../src/errors";
import { createIncident, updateIncident } from "../src/incidents/service";
import { changeMemberRole, removeMember } from "../src/members/service";
import {
  addMember,
  endSession,
  makeAgent,
  makeUser,
  makeWorkspace,
} from "./helpers";
import { deleteIncidentRow, TEST_REALTIME_TOKEN_SECRET } from "./testing";

async function setup() {
  const ana = await makeUser("Ana");
  const { actor: admin, workspace } = await makeWorkspace(ana);
  const { id: incidentId } = await createIncident(admin, {
    title: "Checkout returns 500",
    severity: "SEV2",
  });
  const name = documentName({
    workspaceId: workspace.id,
    incidentId,
    kind: "notes",
  });
  return { ana, admin, workspace, incidentId, name };
}

/** A token for `who`, through the service the web app calls. */
async function tokenFor(
  who: { actor: Parameters<typeof issueDocumentToken>[0]; sessionId: string },
  incidentId: string,
) {
  return (
    await issueDocumentToken(who.actor, who.sessionId, {
      incidentId,
      kind: "notes",
    })
  ).token;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("issueDocumentToken", () => {
  it("names the document, the user and the session", async () => {
    const { ana, admin, incidentId, name } = await setup();
    const issued = await issueDocumentToken(admin, ana.sessionId, {
      incidentId,
      kind: "notes",
    });
    expect(issued.documentName).toBe(name);
    expect(readTokenFor(issued.token, name)).toMatchObject({
      document: name,
      userId: ana.id,
      sessionId: ana.sessionId,
    });
  });

  it("is given to viewers too: they read the notes", async () => {
    const { workspace, incidentId, name } = await setup();
    const { user, actor } = await addMember(workspace, "Vic", "viewer");
    const token = await tokenFor(
      { actor, sessionId: user.sessionId },
      incidentId,
    );
    expect(readTokenFor(token, name).userId).toBe(user.id);
  });

  it("is refused for another workspace's incident, as if it did not exist", async () => {
    const { incidentId } = await setup();
    const bo = await makeUser("Bo");
    const { actor: other } = await makeWorkspace(bo);
    await expect(
      tokenFor({ actor: other, sessionId: bo.sessionId }, incidentId),
    ).rejects.toThrow(NotFound);
  });

  it("is refused for an incident that does not exist", async () => {
    const { ana, admin } = await setup();
    await expect(
      tokenFor({ actor: admin, sessionId: ana.sessionId }, randomUUIDv7()),
    ).rejects.toThrow(NotFound);
  });

  it("is refused to agents: they never write into Yjs", async () => {
    const { ana, workspace, incidentId } = await setup();
    const { actor } = await makeAgent(workspace, ana.id);
    await expect(
      tokenFor({ actor, sessionId: ana.sessionId }, incidentId),
    ).rejects.toThrow(Forbidden);
  });

  it("validates its input", async () => {
    const { ana, admin } = await setup();
    await expect(
      issueDocumentToken(admin, ana.sessionId, {
        incidentId: "not-a-uuid",
        kind: "notes",
      }),
    ).rejects.toThrow(ValidationFailed);
    await expect(
      issueDocumentToken(admin, ana.sessionId, {
        incidentId: randomUUIDv7(),
        kind: "diary",
      }),
    ).rejects.toThrow(ValidationFailed);
  });
});

describe("readTokenFor", () => {
  it("refuses a token for another document", async () => {
    const { ana, admin, workspace, incidentId } = await setup();
    const { id: otherIncident } = await createIncident(admin, {
      title: "Search is slow",
      severity: "SEV3",
    });
    const token = await tokenFor(
      { actor: admin, sessionId: ana.sessionId },
      incidentId,
    );
    const other = documentName({
      workspaceId: workspace.id,
      incidentId: otherIncident,
      kind: "notes",
    });
    expect(() => readTokenFor(token, other)).toThrow(Unauthenticated);
  });

  it("refuses a token after its minute is up", async () => {
    const { ana, admin, incidentId, name } = await setup();
    const token = await tokenFor(
      { actor: admin, sessionId: ana.sessionId },
      incidentId,
    );
    vi.useFakeTimers({ now: Date.now() + 61_000 });
    expect(() => readTokenFor(token, name)).toThrow(Unauthenticated);
  });

  it("refuses a token with a changed payload", async () => {
    const { ana, admin, incidentId, name } = await setup();
    const token = await tokenFor(
      { actor: admin, sessionId: ana.sessionId },
      incidentId,
    );
    const [version, payload, signature] = token.split(".");
    // The same claims, but valid for a year: the signature no longer matches.
    const claims = JSON.parse(
      Buffer.from(payload as string, "base64url").toString(),
    );
    claims.e += 365 * 24 * 3600;
    const changed = Buffer.from(JSON.stringify(claims)).toString("base64url");
    expect(() =>
      readTokenFor(`${version}.${changed}.${signature}`, name),
    ).toThrow(Unauthenticated);
  });

  it("refuses a token signed with another secret", async () => {
    const { ana, name } = await setup();
    // Built by hand like signDocumentToken, with a key that is not REALTIME_TOKEN_SECRET.
    const sign = (secret: string) => {
      const payload = Buffer.from(
        JSON.stringify({
          d: name,
          u: ana.id,
          s: ana.sessionId,
          e: Math.floor(Date.now() / 1000) + 60,
        }),
      ).toString("base64url");
      const mac = createHmac("sha256", secret)
        .update(`v1.${payload}`)
        .digest("base64url");
      return `v1.${payload}.${mac}`;
    };
    expect(() => readTokenFor(sign("x".repeat(40)), name)).toThrow(
      Unauthenticated,
    );
    // The same construction with the real secret passes, so only the key differs.
    expect(readTokenFor(sign(TEST_REALTIME_TOKEN_SECRET), name).userId).toBe(
      ana.id,
    );
  });

  it.each([
    ["empty", ""],
    ["one part", "v1"],
    ["another version", "v2.e30.AAAA"],
    ["four parts", "v1.e30.AAAA.AAAA"],
    ["not base64", "v1.!!!.???"],
    ["very long", `v1.${"a".repeat(2_000)}.AAAA`],
  ])("refuses a malformed token (%s)", async (_, token) => {
    const { name } = await setup();
    expect(() => readTokenFor(token, name)).toThrow(Unauthenticated);
  });

  it("refuses well-signed claims of the wrong shape", () => {
    const now = Math.floor(Date.now() / 1000);
    const token = signDocumentToken({
      document: "x",
      userId: "not-a-uuid",
      sessionId: randomUUIDv7(),
      expiresAt: now + 60,
    });
    expect(readDocumentToken(token, now)).toBeUndefined();
  });
});

describe("checkDocumentAccess", () => {
  async function claimsOf(
    who: { actor: Parameters<typeof issueDocumentToken>[0]; sessionId: string },
    incidentId: string,
    name: string,
  ) {
    return readTokenFor(await tokenFor(who, incidentId), name);
  }

  it("lets admins and responders write, and viewers only read", async () => {
    const { ana, admin, workspace, incidentId, name } = await setup();
    const responder = await addMember(workspace, "Rey", "responder");
    const viewer = await addMember(workspace, "Vic", "viewer");

    const asAdmin = await checkDocumentAccess(
      await claimsOf(
        { actor: admin, sessionId: ana.sessionId },
        incidentId,
        name,
      ),
    );
    expect(asAdmin).toEqual({ actor: admin, readOnly: false, name: "Ana" });
    for (const [who, readOnly] of [
      [responder, false],
      [viewer, true],
    ] as const) {
      const access = await checkDocumentAccess(
        await claimsOf(
          { actor: who.actor, sessionId: who.user.sessionId },
          incidentId,
          name,
        ),
      );
      expect(access).toEqual({
        actor: who.actor,
        readOnly,
        name: who.user.name,
      });
    }
  });

  it("reads the role now, not when the token was signed", async () => {
    const { admin, workspace, incidentId, name } = await setup();
    const rey = await addMember(workspace, "Rey", "responder");
    const claims = await claimsOf(
      { actor: rey.actor, sessionId: rey.user.sessionId },
      incidentId,
      name,
    );
    await changeMemberRole(admin, { userId: rey.user.id, role: "viewer" });
    expect((await checkDocumentAccess(claims)).readOnly).toBe(true);
    await changeMemberRole(admin, { userId: rey.user.id, role: "responder" });
    expect((await checkDocumentAccess(claims)).readOnly).toBe(false);
  });

  it("refuses a removed member as if the incident did not exist", async () => {
    const { admin, workspace, incidentId, name } = await setup();
    const rey = await addMember(workspace, "Rey", "responder");
    const claims = await claimsOf(
      { actor: rey.actor, sessionId: rey.user.sessionId },
      incidentId,
      name,
    );
    await removeMember(admin, { userId: rey.user.id });
    await expect(checkDocumentAccess(claims)).rejects.toThrow(NotFound);
  });

  it("refuses after logging out", async () => {
    const { ana, admin, incidentId, name } = await setup();
    const claims = await claimsOf(
      { actor: admin, sessionId: ana.sessionId },
      incidentId,
      name,
    );
    await endSession(ana.sessionId);
    await expect(checkDocumentAccess(claims)).rejects.toThrow(Unauthenticated);
  });

  it("refuses after the session expired", async () => {
    const { ana, admin, incidentId, name } = await setup();
    const claims = await claimsOf(
      { actor: admin, sessionId: ana.sessionId },
      incidentId,
      name,
    );
    await getDb()
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessions.id, ana.sessionId));
    await expect(checkDocumentAccess(claims)).rejects.toThrow(Unauthenticated);
  });

  it("refuses another person's session", async () => {
    const { admin, incidentId, name } = await setup();
    const bo = await makeUser("Bo");
    // Ana's user id with Bo's session: both rows exist, but they do not belong together.
    const claims = await claimsOf(
      { actor: admin, sessionId: bo.sessionId },
      incidentId,
      name,
    );
    await expect(checkDocumentAccess(claims)).rejects.toThrow(Unauthenticated);
  });

  it("refuses once the incident is deleted", async () => {
    const { ana, admin, workspace, incidentId, name } = await setup();
    const claims = await claimsOf(
      { actor: admin, sessionId: ana.sessionId },
      incidentId,
      name,
    );
    await deleteIncidentRow(workspace.id, incidentId);
    await expect(checkDocumentAccess(claims)).rejects.toThrow(NotFound);
  });
});

describe("the postmortem (step 6.3)", () => {
  async function postmortem() {
    const made = await setup();
    const { workspace, incidentId, admin } = made;
    const name = documentName({
      workspaceId: workspace.id,
      incidentId,
      kind: "postmortem",
    });
    const accessOf = async (who: {
      actor: Parameters<typeof issueDocumentToken>[0];
      sessionId: string;
    }) => {
      const { token } = await issueDocumentToken(who.actor, who.sessionId, {
        incidentId,
        kind: "postmortem",
      });
      return checkDocumentAccess(readTokenFor(token, name));
    };
    const setStatus = (status: "resolved" | "investigating") =>
      updateIncident(admin, { incidentId, status });
    return { ...made, name, accessOf, setStatus };
  }

  it("can be written only while the incident is resolved, and never by viewers", async () => {
    const { ana, admin, workspace, accessOf, setStatus } = await postmortem();
    const asAna = { actor: admin, sessionId: ana.sessionId };
    const { user, actor } = await addMember(workspace, "Vic", "viewer");
    const asVic = { actor, sessionId: user.sessionId };

    expect((await accessOf(asAna)).readOnly).toBe(true);
    await setStatus("resolved");
    expect((await accessOf(asAna)).readOnly).toBe(false);
    expect((await accessOf(asVic)).readOnly).toBe(true);
    await setStatus("investigating");
    expect((await accessOf(asAna)).readOnly).toBe(true);
  });

  it("does not take a token for the notes, or the other way round", async () => {
    const { ana, admin, workspace, incidentId, name } = await postmortem();
    const token = await tokenFor(
      { actor: admin, sessionId: ana.sessionId },
      incidentId,
    );
    expect(() => readTokenFor(token, name)).toThrow(Unauthenticated);
    const other = await issueDocumentToken(admin, ana.sessionId, {
      incidentId,
      kind: "postmortem",
    });
    const notes = documentName({
      workspaceId: workspace.id,
      incidentId,
      kind: "notes",
    });
    expect(() => readTokenFor(other.token, notes)).toThrow(Unauthenticated);
  });

  it("is unavailable, then open, and locked once it is written and the incident reopened", async () => {
    const { admin, workspace, incidentId, name, setStatus } =
      await postmortem();
    const state = () => postmortemState(admin, { incidentId });
    expect(await state()).toBe("unavailable");
    await setStatus("resolved");
    expect(await state()).toBe("open");
    await setStatus("investigating");
    // Reopened before anyone wrote: nothing to show.
    expect(await state()).toBe("unavailable");
    // Saved notes are not a postmortem.
    const notes = name.replace(/postmortem$/, "notes");
    await storeDocument(notes, new Uint8Array([0, 0]));
    expect(await state()).toBe("unavailable");
    await storeDocument(name, new Uint8Array([0, 0]));
    expect(await state()).toBe("locked");
    const { actor: viewer } = await addMember(workspace, "Vic", "viewer");
    expect(await postmortemState(viewer, { incidentId })).toBe("locked");
  });

  it("does not exist for another workspace, an unknown incident or a mangled id", async () => {
    const { admin, incidentId } = await postmortem();
    const { actor: other } = await makeWorkspace(await makeUser("Oto"));
    for (const [actor, id] of [
      [other, incidentId],
      [admin, randomUUIDv7()],
      [admin, "nope"],
    ] as const) {
      await expect(postmortemState(actor, { incidentId: id })).rejects.toThrow(
        NotFound,
      );
    }
  });
});
