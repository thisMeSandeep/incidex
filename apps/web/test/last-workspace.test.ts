import { expect, test } from "vitest";
import { workspaceToOpen } from "../lib/last-workspace";

const mine = [{ slug: "alpha" }, { slug: "beta" }];

test("opens the one used last", () => {
  expect(workspaceToOpen(mine, "beta")).toEqual({ slug: "beta" });
});

test.each([undefined, "", "left-it", "someone-elses"])(
  "opens the first when the cookie says %j",
  (last) => {
    expect(workspaceToOpen(mine, last)).toEqual({ slug: "alpha" });
  },
);

test("opens none for someone in no workspace", () => {
  expect(workspaceToOpen([], "alpha")).toBeUndefined();
});
