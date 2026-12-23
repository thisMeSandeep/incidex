// Postmortem suggestions (step 6.5): who may propose and decide, that a decision happens once, and
// what a reader gets of the postmortem.
import { randomUUIDv7 } from "node:crypto";
import {
  documentName,
  EVENT_REF_MARK,
  suggestionBlocks,
} from "@incidex/shared";
import { afterAll, describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { Actor } from "../src/actor";
import { createAgentToken } from "../src/agents/service";
import { storeDocument } from "../src/documents/service";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "../src/errors";
import { createIncident, updateIncident } from "../src/incidents/service";
import { readPostmortem } from "../src/postmortem/read";
import {
  decidePostmortemSuggestion,
  listPostmortemSuggestions,
  suggestPostmortemSection,
} from "../src/postmortem-suggestions/service";
import { closeRedis } from "../src/redis";
import { addTimelineEvent } from "../src/timeline-events/service";
import { addMember, makeAgent, makeUser, makeWorkspace } from "./helpers";

afterAll(closeRedis);

async function setup() {
  const ana = await makeUser("Ana");
  const { actor: admin, workspace } = await makeWorkspace(ana);
  const { id: incidentId } = await createIncident(admin, {
    title: "Checkout returns 500",
    severity: "SEV2",
  });
  const { id: eventId } = await addTimelineEvent(admin, {
    incidentId,
    eventType: "action",
    body: "Rolled back",
  });
  await updateIncident(admin, { incidentId, status: "resolved" });
  const { actor: agent } = await makeAgent(workspace, ana.id, "Claude");
  const suggest = (
    actor: Actor = agent,
    text = "It broke.",
    id: string = incidentId,
  ) =>
    suggestPostmortemSection(actor, {
      incidentId: id,
      section: "summary",
      text,
    });
  const pending = async () =>
    (await listPostmortemSuggestions(admin, { incidentId })).map((s) => s.id);
  return {
    ana,
    admin,
    workspace,
    incidentId,
    eventId,
    agent,
    suggest,
    pending,
  };
}

describe("suggestPostmortemSection", () => {
  it("saves an agent's text as pending, with its author", async () => {
    const { admin, incidentId, eventId, suggest } = await setup();
    const made = await suggest(undefined, `Rolled back [[evt:${eventId}]].`);
    expect(await listPostmortemSuggestions(admin, { incidentId })).toEqual([
      made,
    ]);
    expect(made).toMatchObject({
      status: "pending",
      createdByType: "agent",
      createdByName: "Claude",
    });
  });

  it("refuses an unresolved incident, another workspace, viewers and unknown ids", async () => {
    const { admin, workspace, incidentId, suggest } = await setup();
    const { actor: other } = await makeWorkspace(await makeUser("Oto"));
    const { actor: viewer } = await addMember(workspace, "Vic", "viewer");
    await expect(suggest(viewer)).rejects.toThrow(Forbidden);
    await expect(suggest(other)).rejects.toThrow(NotFound);
    await expect(suggest(admin, "x", randomUUIDv7())).rejects.toThrow(NotFound);
    await updateIncident(admin, { incidentId, status: "investigating" });
    await expect(suggest()).rejects.toThrow(Conflict);
  });

  it("refuses links that are not this incident's events, and empty or huge text", async () => {
    const { admin, eventId, suggest, pending } = await setup();
    const { id: elsewhere } = await createIncident(admin, {
      title: "Other",
      severity: "SEV4",
    });
    const { id: foreign } = await addTimelineEvent(admin, {
      incidentId: elsewhere,
      eventType: "action",
      body: "x",
    });
    for (const text of [
      `A [[evt:${foreign}]]`,
      `A [[evt:${eventId}]] [[evt:3]]`,
      "A [[evt:]]",
      "  ",
      "x".repeat(5_001),
    ]) {
      await expect(suggest(undefined, text)).rejects.toThrow(ValidationFailed);
    }
    expect(await pending()).toEqual([]);
  });

  it("a retry with the same key adds nothing, and does not bring a decided one back", async () => {
    const { admin, incidentId, agent, pending } = await setup();
    const { id: tokenId } = await createAgentToken(admin, {
      agentId: agent.id,
      scope: "read_write",
    });
    const call = () =>
      suggestPostmortemSection(
        agent,
        { incidentId, section: "impact", text: "Nobody could pay." },
        { tokenId, key: "suggest-impact-1" },
      );
    const first = await call();
    expect((await call()).id).toBe(first.id);
    expect(await pending()).toEqual([first.id]);
    await decidePostmortemSuggestion(admin, {
      suggestionId: first.id,
      decision: "dismissed",
    });
    expect((await call()).id).toBe(first.id);
    expect(await pending()).toEqual([]);
  });

  it("an agent may make 30 on one incident, decided ones included", async () => {
    const { admin, suggest } = await setup();
    const { id } = await suggest();
    await decidePostmortemSuggestion(admin, {
      suggestionId: id,
      decision: "dismissed",
    });
    for (let i = 1; i < 30; i++) await suggest();
    await expect(suggest()).rejects.toMatchObject({ reason: "AGENT_LIMIT" });
    await suggest(admin);
  });
});

describe("decidePostmortemSuggestion", () => {
  const decide = (actor: Actor, suggestionId: string, decision = "accepted") =>
    decidePostmortemSuggestion(actor, { suggestionId, decision });

  it("of two people at the same moment, one wins", async () => {
    const { admin, workspace, suggest, pending } = await setup();
    const { actor: rey } = await addMember(workspace, "Rey", "responder");
    const { id } = await suggest();
    const results = await Promise.allSettled([
      decide(admin, id),
      decide(rey, id),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    const lost = results.find((r) => r.status === "rejected");
    expect(lost?.reason).toMatchObject({ reason: "suggestion_decided" });
    expect(await pending()).toEqual([]);
    await expect(decide(admin, id, "dismissed")).rejects.toThrow(Conflict);
  });

  it("is for people who may write: not agents, viewers or other workspaces", async () => {
    const { admin, workspace, agent, suggest, pending } = await setup();
    const { actor: viewer } = await addMember(workspace, "Vic", "viewer");
    const { actor: other } = await makeWorkspace(await makeUser("Oto"));
    const { id } = await suggest();
    await expect(decide(agent, id)).rejects.toThrow(Forbidden);
    await expect(decide(viewer, id)).rejects.toThrow(Forbidden);
    await expect(decide(other, id)).rejects.toThrow(NotFound);
    await expect(decide(admin, randomUUIDv7())).rejects.toThrow(NotFound);
    await expect(decide(admin, id, "pending")).rejects.toThrow(
      ValidationFailed,
    );
    expect(await pending()).toEqual([id]);
  });

  it("nothing is accepted after the incident was reopened; dismissing still works", async () => {
    const { admin, incidentId, suggest, pending } = await setup();
    const { id } = await suggest();
    await updateIncident(admin, { incidentId, status: "investigating" });
    await expect(decide(admin, id)).rejects.toThrow(Conflict);
    expect(await pending()).toEqual([id]);
    await decide(admin, id, "dismissed");
    expect(await pending()).toEqual([]);
  });
});

describe("readPostmortem", () => {
  const element = (name: string, ...children: (Y.XmlElement | Y.XmlText)[]) => {
    const node = new Y.XmlElement(name);
    node.insert(0, children);
    return node;
  };
  const text = (value: string, attributes = {}) => {
    const node = new Y.XmlText();
    node.insert(0, value, attributes);
    return node;
  };

  it("gives the text of every section, with links, and what is suggested", async () => {
    const { workspace, incidentId, agent, suggest } = await setup();
    const doc = new Y.Doc();
    const link = text("It failed (");
    link.insert(11, "14:03 UTC", {
      [EVENT_REF_MARK]: { eventId: "e1" },
    });
    link.insert(20, ").", { [EVENT_REF_MARK]: null });
    doc
      .getXmlFragment("summary")
      .push([
        element("paragraph", link),
        element("paragraph"),
        element(
          "bulletList",
          element(
            "listItem",
            element("paragraph", text("One")),
            element(
              "bulletList",
              element("listItem", element("paragraph", text("Inner"))),
            ),
          ),
          element("listItem", element("paragraph", text("Two"))),
        ),
        element(
          "paragraph",
          text("a"),
          new Y.XmlElement("hardBreak"),
          text("b"),
        ),
      ]);
    await storeDocument(
      documentName({
        workspaceId: workspace.id,
        incidentId,
        kind: "postmortem",
      }),
      Y.encodeStateAsUpdate(doc),
    );
    await suggest();
    const read = await readPostmortem(agent, { incidentId });
    expect(read).toMatchObject({
      title: "Checkout returns 500",
      status: "resolved",
      pendingSuggestions: [
        { section: "summary", text: "It broke.", createdByName: "Claude" },
      ],
    });
    expect(read.sections).toHaveLength(7);
    expect(read.sections[0]?.text).toBe(
      "It failed (14:03 UTC [[evt:e1]]).\n- One\n  - Inner\n- Two\na\nb",
    );
    expect(read.sections[1]?.text).toBe("");
  });

  it("is empty before anything is written, and NotFound for others", async () => {
    const { agent, incidentId } = await setup();
    const { sections } = await readPostmortem(agent, { incidentId });
    expect(sections.every((s) => s.text === "")).toBe(true);
    const { actor: other } = await makeWorkspace(await makeUser("Oto"));
    await expect(readPostmortem(other, { incidentId })).rejects.toThrow(
      NotFound,
    );
    await expect(readPostmortem(agent, { incidentId: "x" })).rejects.toThrow(
      NotFound,
    );
  });
});

describe("suggestionBlocks", () => {
  it("reads paragraphs, bullets and links; everything else is text", () => {
    expect(
      suggestionBlocks(
        "A [[evt:1]].\r\n\n- B [[evt:2, evt:3]]\n<b>x</b> [[y]]",
      ),
    ).toEqual([
      {
        type: "paragraph",
        pieces: [
          { type: "text", text: "A" },
          { type: "event", eventId: "1" },
          { type: "text", text: "." },
        ],
      },
      {
        type: "bullet",
        pieces: [
          { type: "text", text: "B" },
          { type: "event", eventId: "2" },
          { type: "event", eventId: "3" },
        ],
      },
      { type: "paragraph", pieces: [{ type: "text", text: "<b>x</b> [[y]]" }] },
    ]);
  });
});
