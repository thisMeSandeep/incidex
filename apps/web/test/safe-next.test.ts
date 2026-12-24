import { expect, test } from "vitest";
import { safeNext } from "../lib/safe-next";

test.each(["/w/acme", "/invite/abc?x=//a", "/home#top"])("keeps %s", (next) => {
  expect(safeNext(next)).toBe(next);
});

test.each([
  null,
  undefined,
  "",
  "w/acme",
  "https://evil.com",
  "//evil.com",
  "//[",
  "/\\evil.com",
  "/\t/evil.com",
  "javascript:alert(1)",
])("sends %j to /home", (next) => {
  expect(safeNext(next)).toBe("/home");
});
