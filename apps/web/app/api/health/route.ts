import { checkHealth } from "@incidex/core";
import { connection } from "next/server";

// GET /api/health, for Docker's health check and the deploy workflow. It is public
// (proxy.ts skips /api/), so it says only "ok" or "unavailable", never why.
export async function GET() {
  // Run at request time only. Without this, `next build` would try to prerender the
  // response, and at build time there is no database (and no DATABASE_URL) to check.
  await connection();
  const { ok } = await checkHealth();
  return Response.json(
    { status: ok ? "ok" : "unavailable" },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
