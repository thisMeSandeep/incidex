import { drizzle, type NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { Pool } from "pg";
import * as schema from "./schema";

export interface DbOptions {
  /** This process's share of Postgres' 100 connections. */
  max?: number;
  /** Postgres cancels any single statement that runs longer than this. */
  statementTimeoutMs?: number;
}

/**
 * One pool per process. Every wait has a limit, so a slow query or a stuck transaction
 * becomes an error instead of silently holding one of the pool's connections.
 */
export function createDb(
  url: string,
  { max = 10, statementTimeoutMs = 10_000 }: DbOptions = {},
) {
  const pool = new Pool({
    connectionString: url,
    max,
    // Waiting for a free connection (pool busy, or Postgres down). pg's default is forever.
    connectionTimeoutMillis: 5_000,
    // Enforced by Postgres, so the query is stopped on the server, not just abandoned.
    statement_timeout: statementTimeoutMs,
    // A transaction left open (a bug, or a crashed request) would keep its locks forever.
    idle_in_transaction_session_timeout: 10_000,
  });

  // An idle connection can fail (Postgres restarted). Without a listener, Node treats the
  // error as uncaught and the process exits. The pool drops the client and opens a new one.
  pool.on("error", (error) => {
    console.error("Postgres pool: idle client error", error);
  });

  const db = drizzle({ client: pool, schema });
  return { db, pool };
}

export type Db = ReturnType<typeof createDb>["db"];

/**
 * Anything that can run a query: the pool's `db` or a transaction `tx`. Data functions take
 * this, so the calling service decides whether they run inside a transaction.
 */
export type Executor = PgDatabase<NodePgQueryResultHKT, typeof schema>;
