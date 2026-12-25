/** Stands in for the token where the real one is not known. */
export const TOKEN_PLACEHOLDER = "<token>";

/** Ready to paste, for the agents people use here. Both hold the token, so both are secrets. */
export function agentSetups(url: string, token: string) {
  return [
    {
      id: "json",
      label: "Settings file",
      where:
        "For clients that read mcpServers, like .mcp.json in a project. Don't commit it: the token is a password.",
      text: JSON.stringify(
        {
          mcpServers: {
            incidex: {
              type: "http",
              url,
              headers: { Authorization: `Bearer ${token}` },
            },
          },
        },
        null,
        2,
      ),
    },
    {
      id: "claude",
      label: "Claude Code",
      where: "Run this once, in the project the agent works in.",
      text: `claude mcp add --transport http incidex ${url} --header "Authorization: Bearer ${token}"`,
    },
  ] as const;
}
