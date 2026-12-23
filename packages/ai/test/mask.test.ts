import { describe, expect, it } from "vitest";
import { maskSecrets } from "../src/mask";

describe("maskSecrets", () => {
  it.each([
    [
      "connect failed: postgres://app:hunter2@db.internal:5432/orders",
      "connect failed: postgres://[credentials]@db.internal:5432/orders",
    ],
    [
      "Authorization: Bearer abcdef0123456789.xyz",
      "Authorization: Bearer [token]",
    ],
    [
      "token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk expired",
      "token [jwt] expired",
    ],
    [
      "OPENROUTER_API_KEY=sk-or-v1-0123456789abcdef0123",
      "OPENROUTER_API_KEY=[key]",
    ],
    ["pushed with ghp_0123456789abcdefghijABCDEFGHIJ", "pushed with [key]"],
    ["aws AKIAABCDEFGHIJKLMNOP", "aws [key]"],
    ["agent inx_IuqtdMo_abcdefghijklmnop", "agent [key]"],
    ["Authorization: Bearer abc", "Authorization: Bearer [token]"],
    ['api_key="two words"', 'api_key="[secret]"'],
    ["DB_PASSWORD='two, words'", "DB_PASSWORD='[secret]'"],
    ["DB_PASSWORD=correct-horse-battery", "DB_PASSWORD=[secret]"],
    ['{"client_secret": "s3cr3t-value-123"}', '{"client_secret": "[secret]"}'],
    [
      "paged ana@acme.test and bo.smith+oncall@example.co.uk",
      "paged [email] and [email]",
    ],
  ])("%s", (text, masked) => {
    expect(maskSecrets(text)).toBe(masked);
  });

  it("keeps every line break, also inside a match", () => {
    const text =
      "Authorization: Bearer\nabcdef0123456789\npassword:\nhunter2-hunter2\ntoken=\n'a b'";
    const masked = maskSecrets(text);
    expect(masked).not.toMatch(/abcdef0123456789|hunter2|a b/);
    expect(masked.split("\n")).toHaveLength(text.split("\n").length);
  });

  it("leaves the words a search needs", () => {
    const log = [
      "ERROR: remaining connection slots are reserved",
      "connect ECONNREFUSED 10.0.0.5:5432",
      "DB_POOL_SIZE=50 max_tokens=1000 in v2.15",
      "see https://github.com/acme/api/pull/42",
    ].join("\n");
    expect(maskSecrets(log)).toBe(log);
  });
});
