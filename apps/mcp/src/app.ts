// The MCP server over Streamable HTTP, stateless: every request carries its token, gets its
// own McpServer and leaves nothing behind, so any instance can answer any request.
import {
  type Actor,
  authenticateAgentToken,
  Unauthenticated,
} from "@incidex/core";
import {
  localhostHostValidation,
  localhostOriginValidation,
  toNodeHandler,
} from "@modelcontextprotocol/node";
import { type AuthInfo, createMcpHandler } from "@modelcontextprotocol/server";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { createServer } from "./server";

// The largest tool input is a 20,000-character text, at most 120 KB as JSON (\uXXXX escapes).
const MAX_BODY_BYTES = 256 * 1024;

const logError = (error: unknown) => console.error("MCP request error", error);

/** `buildServer` is replaced only in tests. */
export function createApp(buildServer: typeof createServer = createServer) {
  const handler = createMcpHandler(
    ({ authInfo }) => buildServer(async () => actorOf(authInfo)),
    { onerror: logError },
  );
  const handleMcp = toNodeHandler(handler, {
    onerror: logError,
    maxRequestBodySize: MAX_BODY_BYTES,
  });
  const hostAllowed = localhostHostValidation();
  const originAllowed = localhostOriginValidation();

  const app = express();
  app.disable("x-powered-by");

  // A web page open in the same browser must not reach this server (DNS rebinding, CSRF).
  // These answer 403 themselves. Deployment (3.7) allows its own host name.
  app.use((req, res, next) => {
    if (hostAllowed(req, res) && originAllowed(req, res)) next();
  });

  // No body parser: the token is checked before any of the body is read.
  app.all("/mcp", async (req, res) => {
    const auth = await authenticate(req, res);
    if (auth) await handleMcp(Object.assign(req, { auth }), res);
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: "not_found" });
  });
  // Express' own error page shows the stack trace.
  app.use(
    (error: unknown, _req: Request, res: Response, next: NextFunction) => {
      logError(error);
      if (res.headersSent) return next(error);
      res.status(500).json({ error: "internal_error" });
    },
  );

  return { app, close: () => handler.close() };
}

/** Who is calling; or undefined, after answering 401 or 503. */
async function authenticate(
  req: Request,
  res: Response,
): Promise<AuthInfo | undefined> {
  // Only the header: a token in the URL would end up in logs.
  const token = /^Bearer +(\S+) *$/i.exec(req.headers.authorization ?? "")?.[1];
  try {
    const { tokenId, scope, agent, actor } =
      await authenticateAgentToken(token);
    return {
      // The token's id, not the secret: nothing after this point needs the secret.
      token: tokenId,
      clientId: agent.id,
      scopes: [scope],
      extra: { actor },
    };
  } catch (error) {
    if (error instanceof Unauthenticated) {
      res
        .status(401)
        .set(
          "WWW-Authenticate",
          token
            ? 'Bearer realm="incidex", error="invalid_token"'
            : 'Bearer realm="incidex"',
        )
        .json({ error: "invalid_token", error_description: error.message });
      return;
    }
    // Not a 401: the token may be fine, and a client told otherwise could throw it away.
    logError(error);
    res.status(503).set("Retry-After", "5").json({
      error: "unavailable",
      error_description: "Incidex can't check tokens right now. Try again.",
    });
  }
}

function actorOf(authInfo: AuthInfo | undefined): Actor {
  const actor = authInfo?.extra?.actor;
  // Unreachable: /mcp never gets here without authenticate(). Fail closed if that changes.
  if (!actor) throw new Unauthenticated("This request has no agent token.");
  return actor as Actor;
}
