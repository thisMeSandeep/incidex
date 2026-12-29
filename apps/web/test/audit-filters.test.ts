import { describe, expect, it } from "vitest";
import { auditHref, readAuditFilters } from "../lib/audit-filters";

const ID = "0199f5c4-0000-7000-8000-000000000001";

describe("the audit log's URL", () => {
  it("keeps the filters, and drops what makes no sense", () => {
    const href = auditHref(
      "/audit",
      { agentId: ID, name: "add_finding", outcome: "error" },
      ID,
    );
    expect(readAuditFilters(new URL(href, "http://x").searchParams)).toEqual({
      agentId: ID,
      name: "add_finding",
      outcome: "error",
      before: ID,
    });
    expect(
      readAuditFilters(
        new URLSearchParams("agent=1&name=%00&outcome=fine&before=x"),
      ),
    ).toEqual({});
    expect(auditHref("/audit", {})).toBe("/audit");
  });
});
