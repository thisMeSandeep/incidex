// The schema: phase 1, agents and authors (step 2.1), timeline events and findings (2.2),
// agent tokens (3.2), idempotency keys (3.3), shared documents (4.1), solutions (5.1), their
// keyword search (5.2), embeddings on solutions and incidents (5.3) and their HNSW indexes (5.4),
// postmortem suggestions (6.5), approvals (7.1), the audit log (7.2).
// Every table, column and index here is explained in docs/06-data-model.md.
import { randomUUIDv7 } from "node:crypto";
import {
  AGENT_TOKEN_SCOPES,
  APPROVAL_ACTIONS,
  APPROVAL_STATUSES,
  AUDIT_KINDS,
  AUDIT_OUTCOMES,
  DOCUMENT_KINDS,
  FINDING_CONFIDENCES,
  FINDING_KINDS,
  INCIDENT_STATUSES,
  POSTMORTEM_FIELDS,
  POSTMORTEM_SUGGESTION_STATUSES,
  SEVERITIES,
  TIMELINE_EVENT_TYPES,
} from "@incidex/shared";
import { type SQL, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  json,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  vector,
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

// Nor bytea. pg reads and writes Buffers; both directions make a view of the same memory
// (no copy), so callers see plain Uint8Arrays, as Yjs uses.
const bytea = customType<{ data: Uint8Array; driverData: Buffer }>({
  dataType: () => "bytea",
  toDriver: (value) =>
    Buffer.from(value.buffer, value.byteOffset, value.byteLength),
  fromDriver: (value) =>
    new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
});

// Enum values come from @incidex/shared, so the database, the Zod schemas and the UI share one list.
export const incidentStatus = pgEnum("incident_status", INCIDENT_STATUSES);
export const incidentSeverity = pgEnum("incident_severity", SEVERITIES);
export const timelineEventType = pgEnum(
  "timeline_event_type",
  TIMELINE_EVENT_TYPES,
);
export const findingKind = pgEnum("finding_kind", FINDING_KINDS);
export const findingConfidence = pgEnum(
  "finding_confidence",
  FINDING_CONFIDENCES,
);
export const agentTokenScope = pgEnum("agent_token_scope", AGENT_TOKEN_SCOPES);
export const documentKind = pgEnum("document_kind", DOCUMENT_KINDS);
export const postmortemSection = pgEnum(
  "postmortem_section",
  POSTMORTEM_FIELDS,
);
export const postmortemSuggestionStatus = pgEnum(
  "postmortem_suggestion_status",
  POSTMORTEM_SUGGESTION_STATUSES,
);

export const approvalAction = pgEnum("approval_action", APPROVAL_ACTIONS);
export const approvalStatus = pgEnum("approval_status", APPROVAL_STATUSES);
export const auditKind = pgEnum("audit_kind", AUDIT_KINDS);
export const auditOutcome = pgEnum("audit_outcome", AUDIT_OUTCOMES);

// --- Authors and editors: a human or an agent (docs/06-data-model.md §4.5) ------------------
// Two nullable keys, one per kind of writer. The agent key includes workspace_id, so a row can
// only name an agent of its own workspace. NO ACTION (not RESTRICT): an agent with history
// cannot be deleted alone, but deleting its workspace removes the agent and its rows together.

/** Who wrote the row: exactly one is set (`<table>_one_author`). */
/**
 * How many numbers one embedding holds (step 5.3): mongodb/voyage-4 returns 1024, checked with
 * a real call. A model of another size needs a migration; the worker refuses to write a
 * mismatch rather than fail at the database.
 */
export const EMBEDDING_DIMENSIONS = 1024;

/**
 * An embedding of the row's text and the model that made it (step 5.3). Null until the
 * background job fills it, and cleared by an edit of the text, so "needs an embedding" is
 * "embedding IS NULL, or made by another model". Written only by the embeddings worker.
 */
const embeddingColumns = () => ({
  embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
  embeddingModel: text("embedding_model"),
});

/** Both set or both null: an embedding always says which model made it. */
const embeddingCheck = (
  table: string,
  t: { embedding: AnyPgColumn; embeddingModel: AnyPgColumn },
) =>
  check(
    `${table}_embedding_check`,
    sql`(${t.embedding} IS NULL) = (${t.embeddingModel} IS NULL)`,
  );

const authorColumns = () => ({
  createdByUserId: uuid("created_by_user_id").references(() => users.id),
  createdByAgentId: uuid("created_by_agent_id"),
});

/** Who last edited the row: none until the first edit, then exactly one (`<table>_one_editor`). */
const editorColumns = () => ({
  updatedByUserId: uuid("updated_by_user_id").references(() => users.id),
  updatedByAgentId: uuid("updated_by_agent_id"),
});

function authorConstraints(
  table: string,
  t: {
    workspaceId: AnyPgColumn;
    createdByUserId: AnyPgColumn;
    createdByAgentId: AnyPgColumn;
  },
) {
  return [
    foreignKey({
      name: `${table}_created_by_agent_fkey`,
      columns: [t.workspaceId, t.createdByAgentId],
      foreignColumns: [agents.workspaceId, agents.id],
    }),
    check(
      `${table}_one_author`,
      sql`num_nonnulls(${t.createdByUserId}, ${t.createdByAgentId}) = 1`,
    ),
  ];
}

function editorConstraints(
  table: string,
  t: {
    workspaceId: AnyPgColumn;
    updatedByUserId: AnyPgColumn;
    updatedByAgentId: AnyPgColumn;
  },
) {
  return [
    foreignKey({
      name: `${table}_updated_by_agent_fkey`,
      columns: [t.workspaceId, t.updatedByAgentId],
      foreignColumns: [agents.workspaceId, agents.id],
    }),
    check(
      `${table}_one_editor`,
      sql`num_nonnulls(${t.updatedByUserId}, ${t.updatedByAgentId}) <= 1`,
    ),
  ];
}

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

// --- Ours: written only by packages/core services (CLAUDE.md rules 8 and 9) ----------------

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
    // text + CHECK (the same list as invitations.role and MEMBER_ROLES in @incidex/shared).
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

/**
 * An invite to join a workspace. The email link carries a random token; only its SHA-256
 * hash is stored here, so a leaked database cannot be turned into working invite links.
 */
export const invitations = pgTable(
  "invitations",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    // Stored lower-case; only this address can accept.
    email: text("email").notNull(),
    role: text("role").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    invitedByUserId: uuid("invited_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    check(
      "invitations_role_check",
      sql`${t.role} IN ('admin', 'responder', 'viewer')`,
    ),
    check(
      "invitations_accepted_or_revoked",
      sql`${t.acceptedAt} IS NULL OR ${t.revokedAt} IS NULL`,
    ),
    // At most one open invite per address and workspace.
    uniqueIndex("invitations_one_open_per_email")
      .on(t.workspaceId, t.email)
      .where(sql`${t.acceptedAt} IS NULL AND ${t.revokedAt} IS NULL`),
  ],
);

/**
 * A coding agent that works in one workspace (step 2.1). Not a user and not a member: a person
 * (admin or responder) creates it and names it (3.2 script, 7.3 page), and it authenticates with a token (3.2).
 * Rows it writes point at it through created_by_agent_id (docs/06-data-model.md §4.4).
 */
export const agents = pgTable(
  "agents",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    // Given by a person, never by the agent itself; shown as author, in presence and audit.
    name: text("name").notNull(),
    // Who set it up. No cascade, like incident authors.
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamps.createdAt,
    // While set, none of its tokens work. Disabled, not deleted: its history keeps its author.
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
  },
  (t) => [
    // Adds no rule (id is already unique); it is the target of the composite author keys.
    unique("agents_workspace_id_id_key").on(t.workspaceId, t.id),
    // "Claude Code" and "claude code" cannot both exist in one workspace.
    uniqueIndex("agents_workspace_name_key").on(
      t.workspaceId,
      sql`lower(${t.name})`,
    ),
    check("agents_name_check", sql`char_length(${t.name}) BETWEEN 1 AND 100`),
  ],
);

/**
 * A secret an agent authenticates with (step 3.2). Only its hash is stored, so a leaked
 * database cannot be used to act as an agent. One agent can have several
 * (docs/06-data-model.md §4.8).
 */
export const agentTokens = pgTable(
  "agent_tokens",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    scope: agentTokenScope("scope").notNull(),
    // The admin who made it: accountable for what is done with it.
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: timestamps.createdAt,
    // To the nearest minute, so reading does not cost a write per request.
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    // Where it is used, in a person's words.
    label: text("label"),
    // Refused from then on. Null: it works until it is revoked.
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      name: "agent_tokens_agent_fkey",
      columns: [t.workspaceId, t.agentId],
      foreignColumns: [agents.workspaceId, agents.id],
    }).onDelete("cascade"),
    // Refuses anything that is not a SHA-256 hex digest, such as the token itself.
    check(
      "agent_tokens_label_check",
      sql`char_length(${t.label}) BETWEEN 1 AND 60`,
    ),
    check("agent_tokens_hash_check", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    // Adds no rule (id is already unique); it is the target of the composite key below.
    unique("agent_tokens_workspace_id_id_key").on(t.workspaceId, t.id),
  ],
);

/**
 * What an agent's write returned the first time (step 3.3), so that a retry with the same key
 * returns it again instead of writing twice (docs/06-data-model.md §4.9).
 */
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    tokenId: uuid("token_id").notNull(),
    key: text("key").notNull(),
    // What was called, for the error when a key is reused for something else.
    operation: text("operation").notNull(),
    requestHash: text("request_hash").notNull(),
    // json, not jsonb: it keeps the order of the fields, so a replay is identical. Null only
    // inside the transaction that claims the key; nobody else ever sees that.
    response: json("response"),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    // A second call with the same key waits here for the first one to commit or roll back.
    primaryKey({
      name: "idempotency_keys_pkey",
      columns: [t.tokenId, t.key],
    }),
    foreignKey({
      name: "idempotency_keys_token_fkey",
      columns: [t.workspaceId, t.tokenId],
      foreignColumns: [agentTokens.workspaceId, agentTokens.id],
    }).onDelete("cascade"),
    check(
      "idempotency_keys_key_check",
      sql`char_length(${t.key}) BETWEEN 8 AND 200`,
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
    ...authorColumns(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    ...timestamps,
    search: tsvector("search").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', ${incidents.title}), 'A') || setweight(to_tsvector('english', ${incidents.description}), 'B')`,
    ),
    ...embeddingColumns(),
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
    ...authorConstraints("incidents", t),
    embeddingCheck("incidents", t),
    // Search by meaning (step 5.4): nearest embeddings by cosine distance, approximately.
    index("incidents_embedding_idx").using(
      "hnsw",
      t.embedding.op("vector_cosine_ops"),
    ),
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
    ...authorColumns(),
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
    ...authorConstraints("action_items", t),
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

/**
 * What happened during an incident, and when (step 2.2). Written by people and agents;
 * agents never delete (docs/06-data-model.md §4.6).
 */
export const timelineEvents = pgTable(
  "timeline_events",
  {
    id: id(),
    // A copy of the incident's workspace_id, kept correct by the composite key below.
    workspaceId: uuid("workspace_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    // When it happened (not when it was typed); may be before the incident started.
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    eventType: timelineEventType("event_type").notNull(),
    body: text("body").notNull(),
    ...authorColumns(),
    ...editorColumns(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "timeline_events_incident_fkey",
      columns: [t.workspaceId, t.incidentId],
      foreignColumns: [incidents.workspaceId, incidents.id],
    }).onDelete("cascade"),
    ...authorConstraints("timeline_events", t),
    ...editorConstraints("timeline_events", t),
    check(
      "timeline_events_body_check",
      sql`char_length(${t.body}) BETWEEN 1 AND 5000`,
    ),
    // The timeline of one incident, in order; id breaks ties between equal times.
    index("timeline_events_incident_idx").on(
      t.workspaceId,
      t.incidentId,
      t.occurredAt,
      t.id,
    ),
  ],
);

/**
 * A claim about the cause: a hypothesis or the root cause, with confidence and evidence
 * (step 2.2, docs/06-data-model.md §4.7).
 */
export const findings = pgTable(
  "findings",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    kind: findingKind("kind").notNull(),
    statement: text("statement").notNull(),
    confidence: findingConfidence("confidence").notNull(),
    evidence: text("evidence").notNull().default(""),
    ...authorColumns(),
    ...editorColumns(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "findings_incident_fkey",
      columns: [t.workspaceId, t.incidentId],
      foreignColumns: [incidents.workspaceId, incidents.id],
    }).onDelete("cascade"),
    ...authorConstraints("findings", t),
    ...editorConstraints("findings", t),
    check(
      "findings_statement_check",
      sql`char_length(${t.statement}) BETWEEN 1 AND 1000`,
    ),
    check("findings_evidence_check", sql`char_length(${t.evidence}) <= 20000`),
    index("findings_incident_idx").on(t.workspaceId, t.incidentId, t.createdAt),
  ],
);

/**
 * A known fix: symptoms, root cause, fix, a commit or pull request link (step 5.1,
 * docs/06-data-model.md §4.11). Belongs to the workspace, not to an incident: the incident it
 * came from is optional, and deleting that incident keeps the solution.
 */
export const solutions = pgTable(
  "solutions",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    // The incident it solved, if any. See the composite key below.
    incidentId: uuid("incident_id"),
    title: text("title").notNull(),
    symptoms: text("symptoms").notNull(),
    rootCause: text("root_cause").notNull().default(""),
    fix: text("fix").notNull(),
    link: text("link").notNull().default(""),
    tags: text("tags").array().notNull().default(sql`'{}'`),
    // How often a search result was used (counted from step 5.5).
    usageCount: integer("usage_count").notNull().default(0),
    ...authorColumns(),
    ...editorColumns(),
    ...timestamps,
    // Keyword search (step 5.2, learning/fts/learn.md): what people and agents see (title,
    // tags, symptoms) weighs more than the answer they do not have yet (root cause, fix).
    // solutions_tags_text is a hand-written IMMUTABLE join (migration 0010): array_to_string
    // is only STABLE, which a generated column refuses.
    search: tsvector("search").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', ${solutions.title}), 'A') || setweight(to_tsvector('english', solutions_tags_text(${solutions.tags})), 'A') || setweight(to_tsvector('english', ${solutions.symptoms}), 'B') || setweight(to_tsvector('english', ${solutions.rootCause}), 'C') || setweight(to_tsvector('english', ${solutions.fix}), 'D')`,
    ),
    ...embeddingColumns(),
  },
  (t) => [
    // The migration narrows this to ON DELETE SET NULL (incident_id), as for the commander:
    // a plain SET NULL would also null workspace_id.
    foreignKey({
      name: "solutions_incident_fkey",
      columns: [t.workspaceId, t.incidentId],
      foreignColumns: [incidents.workspaceId, incidents.id],
    }).onDelete("set null"),
    ...authorConstraints("solutions", t),
    ...editorConstraints("solutions", t),
    check(
      "solutions_title_check",
      sql`char_length(${t.title}) BETWEEN 1 AND 200`,
    ),
    check(
      "solutions_text_check",
      sql`char_length(${t.symptoms}) BETWEEN 1 AND 10000 AND char_length(${t.rootCause}) <= 10000 AND char_length(${t.fix}) BETWEEN 1 AND 10000`,
    ),
    // Shown as a link: only http(s), so javascript: can never be stored, even by a core bug.
    check(
      "solutions_link_check",
      sql`${t.link} = '' OR (char_length(${t.link}) <= 2000 AND ${t.link} ~* '^https?://')`,
    ),
    check("solutions_tags_check", sql`cardinality(${t.tags}) <= 10`),
    check("solutions_usage_count_check", sql`${t.usageCount} >= 0`),
    // Adds no rule (id is already unique); the target of solution_uses' composite key (5.5).
    unique("solutions_workspace_id_id_key").on(t.workspaceId, t.id),
    embeddingCheck("solutions", t),
    index("solutions_embedding_idx").using(
      "hnsw",
      t.embedding.op("vector_cosine_ops"),
    ),
    // The list page, newest first: ids are UUID v7, so id order is creation order.
    index("solutions_list_idx").on(t.workspaceId, t.id.desc().nullsFirst()),
    // An incident's solutions, and the SET NULL when an incident is deleted.
    index("solutions_incident_idx").on(t.workspaceId, t.incidentId),
    index("solutions_search_idx").using("gin", t.search),
  ],
);

/**
 * A solution used on an incident (step 5.5): someone pressed "Used this fix" on a suggestion,
 * or an agent called mark_solution_used. One row per solution and incident, so a double click,
 * two people or a retry count once; solutions.usage_count moves with the rows that are
 * actually inserted or deleted (docs/06-data-model.md §4.13).
 */
export const solutionUses = pgTable(
  "solution_uses",
  {
    workspaceId: uuid("workspace_id").notNull(),
    solutionId: uuid("solution_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    // Who marked it.
    ...authorColumns(),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    primaryKey({
      name: "solution_uses_pkey",
      columns: [t.solutionId, t.incidentId],
    }),
    // Both in the same workspace, by the database's own rule; gone with either.
    foreignKey({
      name: "solution_uses_solution_fkey",
      columns: [t.workspaceId, t.solutionId],
      foreignColumns: [solutions.workspaceId, solutions.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "solution_uses_incident_fkey",
      columns: [t.workspaceId, t.incidentId],
      foreignColumns: [incidents.workspaceId, incidents.id],
    }).onDelete("cascade"),
    ...authorConstraints("solution_uses", t),
    // The fixes used on an incident, and the cascade when an incident is deleted.
    index("solution_uses_incident_idx").on(t.workspaceId, t.incidentId),
  ],
);

/**
 * A shared document's Yjs state: an incident's notes (step 4.1), later its postmortem (6.3).
 * apps/realtime holds the live copy and saves it here (docs/06-data-model.md §4.10).
 */
export const documents = pgTable(
  "documents",
  {
    // A copy of the incident's workspace_id, kept correct by the composite key below.
    workspaceId: uuid("workspace_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    kind: documentKind("kind").notNull(),
    // Y.encodeStateAsUpdate: the whole document with its history, never text or JSON.
    state: bytea("state").notNull(),
    ...timestamps,
  },
  (t) => [
    primaryKey({
      name: "documents_pkey",
      columns: [t.workspaceId, t.incidentId, t.kind],
    }),
    foreignKey({
      name: "documents_incident_fkey",
      columns: [t.workspaceId, t.incidentId],
      foreignColumns: [incidents.workspaceId, incidents.id],
    }).onDelete("cascade"),
  ],
);

/**
 * The published copy of an incident's postmortem (step 8.2, docs/06-data-model.md §4.17): what
 * search finds. The shared document goes on changing; this row only when someone publishes again.
 */
export const publishedPostmortems = pgTable(
  "published_postmortems",
  {
    // A copy of the incident's workspace_id, kept correct by the composite key below.
    workspaceId: uuid("workspace_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    // Counts up with each publishing, so one from an outdated page can be refused.
    version: integer("version").notNull().default(1),
    // The Yjs state as it was published, with its formatting.
    state: bytea("state").notNull(),
    // For search: the incident's title at that moment, and the text without formatting.
    title: text("title").notNull(),
    text: text("text").notNull(),
    // A person: agents do not publish. No cascade, like incident authors.
    publishedByUserId: uuid("published_by_user_id")
      .notNull()
      .references(() => users.id),
    publishedAt: timestamp("published_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // The title too: every word of a search must match, and "checkout pool" may have one in each.
    search: tsvector("search").generatedAlwaysAs(
      (): SQL =>
        sql`setweight(to_tsvector('english', ${publishedPostmortems.title}), 'A') || setweight(to_tsvector('english', ${publishedPostmortems.text}), 'C')`,
    ),
    ...embeddingColumns(),
  },
  (t) => [
    primaryKey({
      name: "published_postmortems_pkey",
      columns: [t.workspaceId, t.incidentId],
    }),
    foreignKey({
      name: "published_postmortems_incident_fkey",
      columns: [t.workspaceId, t.incidentId],
      foreignColumns: [incidents.workspaceId, incidents.id],
    }).onDelete("cascade"),
    check(
      "published_postmortems_text_check",
      sql`char_length(${t.text}) BETWEEN 1 AND 300000`,
    ),
    embeddingCheck("published_postmortems", t),
    index("published_postmortems_embedding_idx").using(
      "hnsw",
      t.embedding.op("vector_cosine_ops"),
    ),
    index("published_postmortems_search_idx").using("gin", t.search),
  ],
);

/**
 * Text an agent proposes for a postmortem section (step 6.5, docs/06-data-model.md §4.14). The
 * postmortem itself is a Yjs document, which agents never write: a person adds the text to it,
 * or dismisses it. The row stays, so what was proposed and who decided can be looked up.
 */
export const postmortemSuggestions = pgTable(
  "postmortem_suggestions",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    section: postmortemSection("section").notNull(),
    // Paragraphs, "- " bullets and [[evt:<event id>]] markers.
    text: text("text").notNull(),
    status: postmortemSuggestionStatus("status").notNull().default("pending"),
    // A person: agents do not decide.
    decidedByUserId: uuid("decided_by_user_id").references(() => users.id),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    ...authorColumns(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "postmortem_suggestions_incident_fkey",
      columns: [t.workspaceId, t.incidentId],
      foreignColumns: [incidents.workspaceId, incidents.id],
    }).onDelete("cascade"),
    ...authorConstraints("postmortem_suggestions", t),
    check(
      "postmortem_suggestions_text_check",
      sql`char_length(${t.text}) BETWEEN 1 AND 5000`,
    ),
    check(
      "postmortem_suggestions_decided_check",
      sql`CASE WHEN ${t.status} = 'pending' THEN num_nonnulls(${t.decidedByUserId}, ${t.decidedAt}) = 0 ELSE num_nonnulls(${t.decidedByUserId}, ${t.decidedAt}) = 2 END`,
    ),
    index("postmortem_suggestions_incident_idx").on(
      t.workspaceId,
      t.incidentId,
      t.createdAt,
    ),
  ],
);

/**
 * Something an agent asked for and may not do itself (step 7.1, docs/06-data-model.md §4.15): a
 * person approves or rejects it. The row stays, as the record of who decided what.
 */
export const approvals = pgTable(
  "approvals",
  {
    id: id(),
    workspaceId: uuid("workspace_id").notNull(),
    incidentId: uuid("incident_id").notNull(),
    action: approvalAction("action").notNull(),
    // Why, in the agent's words, for whoever decides.
    reason: text("reason").notNull(),
    status: approvalStatus("status").notNull().default("pending"),
    // Only agents ask: people act.
    requestedByAgentId: uuid("requested_by_agent_id").notNull(),
    // Only people decide. Nobody did when it was superseded.
    decidedByUserId: uuid("decided_by_user_id").references(() => users.id),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      name: "approvals_incident_fkey",
      columns: [t.workspaceId, t.incidentId],
      foreignColumns: [incidents.workspaceId, incidents.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "approvals_requested_by_agent_fkey",
      columns: [t.workspaceId, t.requestedByAgentId],
      foreignColumns: [agents.workspaceId, agents.id],
    }),
    check(
      "approvals_reason_check",
      sql`char_length(${t.reason}) BETWEEN 1 AND 1000`,
    ),
    check(
      "approvals_note_check",
      sql`${t.decisionNote} IS NULL OR (${t.status} = 'rejected' AND char_length(${t.decisionNote}) BETWEEN 1 AND 1000)`,
    ),
    check(
      "approvals_decided_check",
      sql`(${t.status} = 'pending') = (${t.decidedAt} IS NULL) AND (${t.status} IN ('approved', 'rejected')) = (${t.decidedByUserId} IS NOT NULL)`,
    ),
    // One question at a time per incident, whoever asks.
    uniqueIndex("approvals_one_pending_key")
      .on(t.workspaceId, t.incidentId)
      .where(sql`${t.status} = 'pending'`),
    index("approvals_incident_idx").on(
      t.workspaceId,
      t.incidentId,
      t.createdAt,
    ),
    // The approvals page: the latest decisions of a workspace.
    index("approvals_decided_idx").on(t.workspaceId, t.decidedAt),
  ],
);

/**
 * Every call an agent made (step 7.2, docs/06-data-model.md §4.16). Append-only: a trigger in the
 * migration refuses UPDATE, and DELETE unless the whole workspace goes.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    // UUID v7: in the order the calls ended, which is the order they are listed in.
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").notNull(),
    // A copy, unlike everywhere else: what it was called at the time.
    agentName: text("agent_name").notNull(),
    // No keys on these two: what they point at may be deleted, the entry stays.
    tokenId: uuid("token_id").notNull(),
    incidentId: uuid("incident_id"),
    kind: auditKind("kind").notNull(),
    name: text("name").notNull(),
    // Masked and shortened. json, not jsonb: arguments stay in the order they were sent.
    input: json("input").notNull(),
    outcome: auditOutcome("outcome").notNull(),
    // What the agent was told, when it failed.
    error: text("error"),
    durationMs: integer("duration_ms").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    foreignKey({
      name: "audit_log_agent_fkey",
      columns: [t.workspaceId, t.agentId],
      foreignColumns: [agents.workspaceId, agents.id],
    }),
    // The page, newest first: all, one agent's, one tool's.
    index("audit_log_workspace_idx").on(t.workspaceId, t.id),
    index("audit_log_agent_idx").on(t.workspaceId, t.agentId, t.id),
    index("audit_log_name_idx").on(t.workspaceId, t.name, t.id),
  ],
);
