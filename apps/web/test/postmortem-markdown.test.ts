// The Markdown export (step 8.2), from documents as the real editor saves them.
import {
  postmortemFileName,
  postmortemMarkdown,
} from "@incidex/shared/postmortem-markdown";
import { getSchema } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { prosemirrorToYXmlFragment } from "@tiptap/y-tiptap";
import { describe, expect, test } from "vitest";
import * as Y from "yjs";
import {
  AiGenerated,
  EventRef,
} from "../app/(app)/w/[slug]/incidents/[id]/postmortem-marks";

const schema = getSchema([StarterKit, EventRef, AiGenerated]);
const facts = {
  title: "Checkout returns 500",
  severity: "SEV2",
  status: "Resolved",
  startedAt: new Date("2026-12-30T09:05:00Z"),
  resolvedAt: new Date("2026-12-30T11:15:00Z"),
  duration: "2h 10m",
};

type Json = Record<string, unknown>;
const p = (...content: Json[]) => ({ type: "paragraph", content });
const t = (text: string, ...marks: (string | Json)[]) => ({
  type: "text",
  text,
  marks: marks.map((m) => (typeof m === "string" ? { type: m } : m)),
});
const br = { type: "hardBreak" };
const item = (...content: Json[]) => ({ type: "listItem", content });
const bullets = (...content: Json[]) => ({ type: "bulletList", content });

const whole = (doc: Y.Doc) =>
  postmortemMarkdown(facts, (field) => doc.getXmlFragment(field));

/** What a summary of these blocks becomes. */
function md(...content: Json[]) {
  const doc = new Y.Doc();
  prosemirrorToYXmlFragment(
    schema.nodeFromJSON({ type: "doc", content }),
    doc.getXmlFragment("summary"),
  );
  return /## Summary\n\n([\s\S]*?)\n\n## Impact/.exec(whole(doc))?.[1];
}

describe("postmortemMarkdown", () => {
  test("has the facts, every section in order, and says which are empty", () => {
    const file = whole(new Y.Doc());
    expect(file).toMatch(
      /^# Postmortem: Checkout returns 500\n\n- \*\*Severity:\*\* SEV2\n- \*\*Status:\*\* Resolved\n- \*\*Started:\*\* 2026-12-30 09:05 UTC\n- \*\*Resolved:\*\* 2026-12-30 11:15 UTC \(after 2h 10m\)\n\n## Summary\n\n\*Nothing written\.\*\n/,
    );
    expect(file.match(/^## /gm)).toHaveLength(7);
    expect(file.endsWith("*Nothing written.*\n")).toBe(true);
  });

  test("keeps bold text whole around other marks, with its spaces outside", () => {
    expect(
      md(
        p(
          t("It "),
          t("broke ", "bold"),
          t("at 14:03", "bold", {
            type: "eventRef",
            attrs: { eventId: "e1" },
          }),
          t(" very", "bold", "italic"),
          t(" ", "bold"),
          t("badly", "strike"),
        ),
      ),
    ).toBe("It **broke at 14:03 *very*** ~~badly~~");
  });

  test("uses tags where Markdown would not see its delimiters", () => {
    expect(md(p(t("原因：", "bold"), t("数据库")))).toBe(
      "<strong>原因：</strong>数据库",
    );
    expect(md(p(t("a", "bold"), t("b", "italic")))).toBe(
      "<strong>a</strong>*b*",
    );
    expect(md(p(t("re"), t("start", "bold"), t("ed (now)")))).toBe(
      "re**start**ed (now)",
    );
  });

  test("code is not escaped, and its fence is longer than what is inside", () => {
    expect(md(p(t("a_*b*", "code"), t(" "), t("x`y`", "code")))).toBe(
      "`a_*b*` `` x`y` ``",
    );
    expect(
      md({
        type: "codeBlock",
        attrs: { language: "ts" },
        content: [t("a\n```\n  *b*")],
      }),
    ).toBe("````ts\na\n```\n  *b*\n````");
  });

  test("nests lists, and lets an item hold more than one block", () => {
    expect(
      md(
        bullets(
          item(p(t("One")), bullets(item(p(t("Inner"))))),
          item(p(t("Two")), p(t("More"))),
        ),
        {
          type: "orderedList",
          attrs: { start: 9 },
          content: [item(p(t("Nine"))), item(p(t("Ten"), br, t("on")))],
        },
      ),
    ).toBe("- One\n  - Inner\n- Two\n\n  More\n\n9. Nine\n10. Ten\\\n    on");
  });

  test("headings go below the section's; quotes and rules", () => {
    expect(
      md(
        { type: "heading", attrs: { level: 1 }, content: [t("Why")] },
        { type: "blockquote", content: [p(t("a")), p(t("b"))] },
        { type: "horizontalRule" },
        p(),
        p(t("end")),
      ),
    ).toBe("### Why\n\n> a\n>\n> b\n\n---\n\nend");
  });

  test("text that looks like Markdown or HTML stays text", () => {
    expect(
      md(
        p(t("<script>alert(1)</script> &lt; [x](y) *a* snake_case _b_ ~5")),
        p(t("# no"), br, t("- no"), br, t("1. no"), br, t("> no")),
        p(t("---")),
      ),
    ).toBe(
      "\\<script>alert(1)\\</script> \\&lt; \\[x\\](y) \\*a\\* snake_case \\_b\\_ \\~5\n\n\\# no\\\n\\- no\\\n1\\. no\\\n\\> no\n\n\\---",
    );
  });

  test("links: only addresses that are safe to click", () => {
    const link = (href: string) => ({ type: "link", attrs: { href } });
    expect(
      md(
        p(
          t("docs", link("https://a.test/x_(1)")),
          t(" "),
          t("bad", link("javascript:alert(1)")),
        ),
      ),
    ).toBe("[docs](<https://a.test/x_(1)>) bad");
  });

  test("says that a section holds AI text nobody checked", () => {
    expect(md(p(t("Drafted", "aiGenerated")))).toBe(
      "*Contains text written by AI that nobody has checked yet.*\n\nDrafted",
    );
  });

  test("keeps the text of a block and a mark it does not know", () => {
    const doc = new Y.Doc();
    const odd = new Y.XmlElement("callout");
    const text = new Y.XmlText();
    text.insert(0, "Still here", { sparkle: {}, link: "odd" });
    odd.insert(0, [text]);
    doc.getXmlFragment("summary").insert(0, [odd]);
    expect(whole(doc)).toContain("## Summary\n\nStill here\n");
  });
});

test("postmortemFileName is a safe name in any script", () => {
  const day = facts.startedAt;
  const name = (title: string) => postmortemFileName(title, day);
  expect(name("Checkout: 500s / “cart”")).toBe(
    "postmortem-2026-12-30-checkout-500s-cart.md",
  );
  expect(name("../../etc")).toBe("postmortem-2026-12-30-etc.md");
  expect(name("決済エラー")).toBe("postmortem-2026-12-30-決済エラー.md");
  expect(name("🔥")).toBe("postmortem-2026-12-30.md");
  expect(name("x".repeat(200)).length).toBeLessThan(90);
});
