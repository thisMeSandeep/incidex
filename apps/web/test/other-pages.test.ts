// The addresses of the solutions and members lists, and the setup text for agents (step U.8).
import { describe, expect, it } from "vitest";
import { agentSetups } from "../lib/agent-setup";
import {
  ALL_MEMBERS,
  inMembersView,
  readMembersView,
  writeMembersView,
} from "../lib/members-view";
import {
  readSolutionFilters,
  solutionListInput,
  solutionsHref,
} from "../lib/solution-filters";

const params = (text: string) => new URLSearchParams(text);

describe("the solutions list's address", () => {
  it("comes back as it was written", () => {
    const view = {
      q: "pool size",
      tags: ["tls", "nginx"],
      writers: ["agent" as const],
      sort: { by: "used" as const, order: "asc" as const },
      limit: 50,
    };
    const href = solutionsHref("/s", view, 3);
    expect(readSolutionFilters(params(href.slice(3)))).toEqual(view);
    expect(solutionListInput(params(href.slice(3)))).toMatchObject({ page: 3 });
  });

  it("drops what makes no sense", () => {
    const long = "x".repeat(300);
    const view = readSolutionFilters(
      params(
        `q=${long}&tag=${long}&tag=TLS&tag=tls&tag=%00&by=robot&sort=x&limit=7&page=-1`,
      ),
    );
    expect(view).toEqual({ q: "x".repeat(200), tags: ["tls"], writers: [] });
    expect(solutionsHref("/s", { q: "", tags: [], writers: [] })).toBe("/s");
  });
});

describe("the members list's view", () => {
  it("keeps what else is in the address, and drops unknown roles", () => {
    const view = readMembersView(params("q=lea&role=admin&role=boss"));
    expect(view).toEqual({ q: "lea", roles: ["admin"] });
    expect(writeMembersView("?x=1", view)).toBe("?x=1&q=lea&role=admin");
    expect(writeMembersView("?q=lea", ALL_MEMBERS)).toBe("");
  });

  it("finds by name or email, within the roles", () => {
    const lea = { name: "Lea", email: "l@acme.test", role: "admin" as const };
    expect(inMembersView(lea, { q: "ACME", roles: [] })).toBe(true);
    expect(inMembersView(lea, { q: "lea", roles: ["viewer"] })).toBe(false);
  });
});

it("both setups hold the address and the token", () => {
  for (const { text } of agentSetups("https://mcp.test/mcp", "inx_abc")) {
    expect(text).toContain("https://mcp.test/mcp");
    expect(text).toContain("Bearer inx_abc");
  }
});
