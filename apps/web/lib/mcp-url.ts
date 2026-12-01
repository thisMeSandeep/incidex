/**
 * Where agents connect: the public host in production, this machine in development (the same
 * settings as apps/mcp/src/http.ts).
 */
export function mcpUrl(): string {
  const host = process.env.MCP_PUBLIC_HOST;
  return host
    ? `https://${host}/mcp`
    : `http://127.0.0.1:${process.env.MCP_PORT || 3002}/mcp`;
}
