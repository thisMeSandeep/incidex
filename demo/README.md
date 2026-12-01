# Demo project

`quotes/` is a small shop service with one deliberate bug: its test suite fails. It exists to
watch a coding agent find a failure, investigate it and record it in Incidex through MCP
(`docs/01-idea.md`, scenario steps 1 to 4).

It is not part of the workspaces, so `bun run test` and CI do not run it.

Give the agent a copy of `quotes/` outside this repository: in here it would read `CLAUDE.md`
and this file, and know too much.

```sh
cp -R demo/quotes /tmp/quotes && cd /tmp/quotes && npm test
```
