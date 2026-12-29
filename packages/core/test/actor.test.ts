// Every cell of the permission matrix in docs/06-data-model.md §7.1 that `can` covers.
import type { MemberRole } from "@incidex/shared";
import { describe, expect, it } from "vitest";
import { type Action, type Actor, assertCan, can } from "../src/actor";

const ROLES: MemberRole[] = ["admin", "responder", "viewer"];

const MATRIX: Record<Action, MemberRole[]> = {
  "incidents.read": ["admin", "responder", "viewer"],
  "incidents.write": ["admin", "responder"],
  "incidents.command": ["admin", "responder"],
  "incidents.delete": ["admin"],
  "actionItems.write": ["admin", "responder"],
  "timelineEvents.write": ["admin", "responder"],
  "findings.write": ["admin", "responder"],
  "solutions.write": ["admin", "responder"],
  "agents.manage": ["admin", "responder"],
  "audit.read": ["admin", "responder"],
  "members.read": ["admin", "responder", "viewer"],
  "members.manage": ["admin"],
  "workspace.leave": ["admin", "responder", "viewer"],
};

function actorWith(role: MemberRole): Actor {
  return { type: "human", id: "u", workspaceId: "w", role };
}

describe("permission matrix", () => {
  for (const [action, allowed] of Object.entries(MATRIX)) {
    for (const role of ROLES) {
      const expected = allowed.includes(role);
      it(`${role} ${expected ? "can" : "cannot"} ${action}`, () => {
        expect(can(actorWith(role), action as Action)).toBe(expected);
      });
    }
  }
});

describe("what a refused agent is told", () => {
  const agent: Actor = { ...actorWith("viewer"), type: "agent" };

  it("a read-only token: which scope it needs, and who to ask", () => {
    for (const action of Object.keys(MATRIX).filter((a) =>
      a.endsWith(".write"),
    )) {
      expect(() => assertCan(agent, action as Action)).toThrow(
        /read-only.*admin.*read_write/,
      );
    }
  });

  it("something no token allows: ask a person, not for another token", () => {
    const writer: Actor = { ...agent, role: "responder" };
    for (const actor of [agent, writer]) {
      for (const action of ["agents.manage", "audit.read"] as const) {
        expect(can(actor, action)).toBe(false);
        expect(() => assertCan(actor, action)).toThrow(/Ask a person/);
      }
    }
  });
});
