// Every cell of the permission matrix in docs/06-data-model.md §7.1 that `can` covers.
import type { MemberRole } from "@incidex/shared";
import { describe, expect, it } from "vitest";
import { type Action, type Actor, can } from "../src/actor";

const ROLES: MemberRole[] = ["admin", "responder", "viewer"];

const MATRIX: Record<Action, MemberRole[]> = {
  "incidents.read": ["admin", "responder", "viewer"],
  "incidents.write": ["admin", "responder"],
  "incidents.command": ["admin", "responder"],
  "actionItems.write": ["admin", "responder"],
  "timelineEvents.write": ["admin", "responder"],
  "findings.write": ["admin", "responder"],
  "agents.manage": ["admin"],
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
