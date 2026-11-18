// The phase 1 schema. Every table, column and index here is explained in docs/06-data-model.md.
import { randomUUIDv7 } from "node:crypto";
import { INCIDENT_STATUSES, SEVERITIES } from "@incidex/shared";
import { type SQL, sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

// IDs are UUID v7, made in application code: Postgres 17 has no uuidv7() (it arrived in 18).
const id = () =>
  uuid("id")
    .primaryKey()
    .$defaultFn(() => randomUUIDv7());

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
};

// Drizzle has no built-in tsvector type.
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

// Enum values come from @incidex/shared, so the database, the Zod schemas and the UI share one list.
export const incidentStatus = pgEnum("incident_status", INCIDENT_STATUSES);
export const incidentSeverity = pgEnum("incident_severity", SEVERITIES);

// --- Owned by Better Auth ------------------------------------------------------------------
export const users = pgTable("users", {
  id: id(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  ...timestamps,
});

/** A logged-in browser. The cookie holds `token`; deleting the row logs that browser out. */
export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    ...timestamps,
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

/**
 * A way to log in: provider "credential" holds the password hash; "github" links a GitHub
 * account. One user can have several.
 */
export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    providerId: text("provider_id").notNull(),
    // The user's id at the provider (for "credential", the user's own id).
    accountId: text("account_id").notNull(),
    password: text("password"),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    ...timestamps,
  },
  (t) => [
    index("accounts_user_id_idx").on(t.userId),
    // One GitHub account can belong to only one Incidex user.
    unique("accounts_provider_account_key").on(t.providerId, t.accountId),
  ],
);

/** Short-lived tokens: email verification, password reset, OAuth state. */
export const verifications = pgTable(
  "verifications",
  {
    id: id(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

export const workspaces = pgTable("workspaces", {
  id: id(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  slug: text("slug").notNull().unique(),
  createdAt: timestamps.createdAt,
});

export const members = pgTable(
  "members",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // text + CHECK, not an enum: Better Auth writes this column as a string.
    role: text("role").notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    // One membership per user and workspace; also the target of the commander/owner keys.
    unique("members_workspace_id_user_id_key").on(t.workspaceId, t.userId),
    index("members_user_id_idx").on(t.userId),
    check(
      "members_role_check",
      sql`${t.role} IN ('admin', 'responder', 'viewer')`,
    ),
  ],
);

// --- Ours ----------------------------------------------------------------------------------

export const incidents = pgTable(
  "incidents",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    severity: incidentSeverity("severity").notNull(),
    status: incidentStatus("status").notNull().default("investigating"),
    commanderId: uuid("commander_id"),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    ...timestamps,
    search: tsvector("search").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', ${incidents.title}), 'A') || setweight(to_tsvector('english', ${incidents.description}), 'B')`,
    ),
  },
  (t) => [
    // Adds no rule (id is already unique); it is the target of action_items' composite key.
    unique("incidents_workspace_id_id_key").on(t.workspaceId, t.id),
    // The migration narrows this to ON DELETE SET NULL (commander_id): Drizzle cannot express
    // the column list, and a plain SET NULL would also null workspace_id.
    foreignKey({
      name: "incidents_commander_fkey",
      columns: [t.workspaceId, t.commanderId],
      foreignColumns: [members.workspaceId, members.userId],
    }).onDelete("set null"),
    check(
      "incidents_title_check",
      sql`char_length(${t.title}) BETWEEN 1 AND 200`,
    ),
    check(
      "incidents_resolved_at_matches_status",
      sql`(${t.status} = 'resolved') = (${t.resolvedAt} IS NOT NULL)`,
    ),
    check(
      "incidents_resolved_after_started",
      sql`${t.resolvedAt} IS NULL OR ${t.resolvedAt} >= ${t.startedAt}`,
    ),
    // nullsFirst() matches Postgres' default for ORDER BY ... DESC. Drizzle would otherwise
    // write NULLS LAST, and the list query could not read rows from the index already sorted.
    index("incidents_list_idx").on(
      t.workspaceId,
      t.startedAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    index("incidents_search_idx").using("gin", t.search),
  ],
);

export const actionItems = pgTable(
  "action_items",
  {
    id: id(),
    // A copy of the incident's workspace_id, kept correct by the composite key below.
    workspaceId: uuid("workspace_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    title: text("title").notNull(),
    ownerId: uuid("owner_id"),
    dueDate: date("due_date"),
    doneAt: timestamp("done_at", { withTimezone: true }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "action_items_incident_fkey",
      columns: [t.workspaceId, t.incidentId],
      foreignColumns: [incidents.workspaceId, incidents.id],
    }).onDelete("cascade"),
    // The migration narrows this to ON DELETE SET NULL (owner_id), as for the commander.
    foreignKey({
      name: "action_items_owner_fkey",
      columns: [t.workspaceId, t.ownerId],
      foreignColumns: [members.workspaceId, members.userId],
    }).onDelete("set null"),
    check(
      "action_items_title_check",
      sql`char_length(${t.title}) BETWEEN 1 AND 200`,
    ),
    index("action_items_incident_idx").on(
      t.workspaceId,
      t.incidentId,
      t.createdAt,
    ),
  ],
);
