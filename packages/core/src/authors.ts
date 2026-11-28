// Reading "who wrote this" and "who last edited it" (docs/06-data-model.md §4.5). Used by the
// data layers only. Each writer is a human or an agent, so every read joins both tables with a
// LEFT JOIN: an inner join on users would hide every row an agent wrote.
import { agents, users } from "@incidex/db";
import { type AnyColumn, eq, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

export type WriterType = "human" | "agent";

/** Aliases for one writer (author or editor), named so several can join one query. */
export function writerTables(name: string) {
  return {
    user: alias(users, `${name}_user`),
    agent: alias(agents, `${name}_agent`),
  };
}

type WriterTables = ReturnType<typeof writerTables>;

/** The ON conditions joining a writer's two columns to its aliases. */
export function writerJoins(
  tables: WriterTables,
  userId: AnyColumn,
  agentId: AnyColumn,
): { user: SQL; agent: SQL } {
  return {
    user: eq(tables.user.id, userId),
    agent: eq(tables.agent.id, agentId),
  };
}

/**
 * The author as three fields, always set (the `*_one_author` CHECK guarantees exactly one
 * column holds a value).
 */
export function authorFields(
  tables: WriterTables,
  userId: AnyColumn,
  agentId: AnyColumn,
) {
  return {
    createdByType: sql<WriterType>`CASE WHEN ${agentId} IS NULL THEN 'human' ELSE 'agent' END`,
    createdById: sql<string>`coalesce(${userId}, ${agentId})`,
    createdByName: sql<string>`coalesce(${tables.user.name}, ${tables.agent.name})`,
  };
}

/** The last editor as three fields, all null until the row is first edited. */
export function editorFields(
  tables: WriterTables,
  userId: AnyColumn,
  agentId: AnyColumn,
) {
  return {
    updatedByType: sql<WriterType | null>`CASE WHEN ${agentId} IS NOT NULL THEN 'agent' WHEN ${userId} IS NOT NULL THEN 'human' END`,
    updatedById: sql<string | null>`coalesce(${userId}, ${agentId})`,
    updatedByName: sql<
      string | null
    >`coalesce(${tables.user.name}, ${tables.agent.name})`,
  };
}
