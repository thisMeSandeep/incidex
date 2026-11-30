// The command-line script, as a person would run it (a separate Bun process).
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import { testDatabaseUrl } from "@incidex/db/testing";
import { beforeAll, describe, expect, test } from "vitest";
import { authenticateAgentToken, listAgents } from "../src/agents/service";
import { addMember, makeUser, makeWorkspace } from "./helpers";

const script = resolve(import.meta.dirname, "../scripts/agent-tokens.ts");

function run(...args: string[]) {
  return new Promise<{ code: number; stdout: string; stderr: string }>(
    (done) => {
      const env = { PATH: process.env.PATH, DATABASE_URL: testDatabaseUrl() };
      const child = execFile(
        "bun",
        [script, ...args],
        { env },
        (_, stdout, stderr) =>
          done({ code: child.exitCode ?? -1, stdout, stderr }),
      );
    },
  );
}

let admin: Awaited<ReturnType<typeof makeWorkspace>>["actor"];
let who: string[];
let asResponder: string[];

beforeAll(async () => {
  const ana = await makeUser("Ana");
  const made = await makeWorkspace(ana);
  admin = made.actor;
  const bo = await addMember(made.workspace, "Bo", "responder");
  who = ["--workspace", made.workspace.slug, "--as", ana.email.toUpperCase()];
  asResponder = ["--workspace", made.workspace.slug, "--as", bo.user.email];
});

describe("agent-tokens", () => {
  test("creates the agent and a working token, alone on stdout", async () => {
    const args = ["--agent", "Claude Code", "--scope", "read"];
    const { code, stdout, stderr } = await run("create", ...who, ...args);
    expect(code, stderr).toBe(0);
    expect(stderr).toMatch(/New agent "Claude Code"/);
    const auth = await authenticateAgentToken(stdout.trimEnd());
    expect(auth.agent.name).toBe("Claude Code");
    expect(auth.scope).toBe("read");
  });

  test("a second token for the same name, in any case, is for the same agent", async () => {
    const args = ["--agent", " claude code", "--scope", "read_write"];
    const { stdout, stderr } = await run("create", ...who, ...args);
    expect(stderr).toMatch(/Existing agent "Claude Code"/);
    expect((await authenticateAgentToken(stdout.trimEnd())).scope).toBe(
      "read_write",
    );
    expect(await listAgents(admin)).toHaveLength(1);
  });

  test("revokes by id; without an id, lists the ids and never a token", async () => {
    const args = ["--agent", "Codex", "--scope", "read"];
    const token = (await run("create", ...who, ...args)).stdout.trimEnd();
    const { tokenId } = await authenticateAgentToken(token);

    const listed = await run("revoke", ...who);
    expect(listed.code).toBe(0);
    expect(listed.stdout).toContain(tokenId);
    expect(listed.stdout).not.toContain("inx_");

    expect((await run("revoke", ...who, "--token", tokenId)).code).toBe(0);
    await expect(authenticateAgentToken(token)).rejects.toThrow(/revoked/);
  });

  test("mistakes exit with 1 and a message, not a stack trace", async () => {
    const agent = ["--agent", "X", "--scope", "read"];
    const cases: [string[], RegExp][] = [
      [["create"], /Usage/],
      [["create", ...who, "--agent", "X"], /Usage/],
      [["create", ...who, "--bogus"], /Usage/],
      [["frobnicate", ...who], /Usage/],
      [["create", ...who, "--agent", "X", "--scope", "admin"], /scope must be/],
      [
        ["create", "--workspace", "nope", "--as", "a@b.c", ...agent],
        /No workspace/,
      ],
      [
        ["create", ...who.slice(0, 2), "--as", "nobody@test.local", ...agent],
        /not a member/,
      ],
      [["create", ...asResponder, ...agent], /role \(responder\) cannot/],
      [["revoke", ...who, "--token", "junk"], /Unknown token/],
    ];
    for (const [args, message] of cases) {
      const { code, stdout, stderr } = await run(...args);
      expect(code, args.join(" ")).toBe(1);
      expect(stderr).toMatch(message);
      expect(stderr).not.toMatch(/ at .*\.ts:\d/);
      expect(stdout).toBe("");
    }
  }, 20_000);
});
