import { z } from "zod";

export const SEVERITIES = ["SEV1", "SEV2", "SEV3", "SEV4"] as const;

// The message tells the caller (a person or an agent) exactly what to fix.
export const severitySchema = z.enum(SEVERITIES, {
  error: `severity must be one of ${SEVERITIES.join(", ")}`,
});

export type Severity = z.infer<typeof severitySchema>;

/** One message per field, from a failed safeParse. For forms (and later MCP error results). */
export function firstFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");
    out[field] ??= issue.message;
  }
  return out;
}

// --- Accounts ---------------------------------------------------------------------------
// Used by the sign-up and log-in forms, and by Better Auth's config in packages/core.

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const signUpSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter your name")
    .max(100, "Name must be at most 100 characters"),
  email: z.email("Enter a valid email address"),
  password: z
    .string()
    .min(
      PASSWORD_MIN_LENGTH,
      `Password must be at least ${PASSWORD_MIN_LENGTH} characters`,
    )
    .max(
      PASSWORD_MAX_LENGTH,
      `Password must be at most ${PASSWORD_MAX_LENGTH} characters`,
    ),
});

export type SignUpInput = z.infer<typeof signUpSchema>;

// Log-in checks only that fields are filled: the length rules belong to sign-up, and a
// detailed error here would tell an attacker which part was wrong.
export const signInSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

export type SignInInput = z.infer<typeof signInSchema>;

/** "Send a new confirmation link": only the address. */
export const resendVerificationSchema = z.object({
  email: z.email("Enter a valid email address"),
});

// --- Workspaces, members, invitations -----------------------------------------------------

/** Human roles in a workspace, most to least powerful. Agents are not members. */
export const MEMBER_ROLES = ["admin", "responder", "viewer"] as const;

export const memberRoleSchema = z.enum(MEMBER_ROLES, {
  error: `role must be one of ${MEMBER_ROLES.join(", ")}`,
});

export type MemberRole = z.infer<typeof memberRoleSchema>;

export const createWorkspaceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a workspace name")
    .max(80, "Name must be at most 80 characters"),
  // Appears in URLs: /w/<slug>
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      "Use lowercase letters, numbers and single hyphens",
    )
    .min(3, "Slug must be at least 3 characters")
    .max(40, "Slug must be at most 40 characters"),
  description: z
    .string()
    .trim()
    .max(500, "Description must be at most 500 characters")
    .default(""),
});

export type CreateWorkspaceInput = z.input<typeof createWorkspaceSchema>;

export const inviteMemberSchema = z.object({
  // Normalize first, then validate: z.email() alone rejects " Bo@Acme.test ".
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Enter a valid email address")),
  role: memberRoleSchema,
});

export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

export const changeMemberRoleSchema = z.object({
  userId: z.uuid("Unknown member"),
  role: memberRoleSchema,
});

export type ChangeMemberRoleInput = z.infer<typeof changeMemberRoleSchema>;

export const removeMemberSchema = z.object({
  userId: z.uuid("Unknown member"),
});

export type RemoveMemberInput = z.infer<typeof removeMemberSchema>;

export const invitationIdSchema = z.object({
  invitationId: z.uuid("Unknown invitation"),
});

export type InvitationIdInput = z.infer<typeof invitationIdSchema>;

// --- Agents -----------------------------------------------------------------------------

export const AGENT_NAME_MAX = 100;

export const createAgentSchema = z.object({
  name: z
    .string("Enter a name")
    .trim()
    .min(1, "Enter a name")
    .max(AGENT_NAME_MAX, `Name must be at most ${AGENT_NAME_MAX} characters`),
});

export type CreateAgentInput = z.infer<typeof createAgentSchema>;

/** What a token may do: only read, or also write (docs/06-data-model.md §4.8). */
export const AGENT_TOKEN_SCOPES = ["read", "read_write"] as const;

export const agentTokenScopeSchema = z.enum(AGENT_TOKEN_SCOPES, {
  error: `scope must be one of ${AGENT_TOKEN_SCOPES.join(", ")}`,
});

export type AgentTokenScope = z.infer<typeof agentTokenScopeSchema>;

export const AGENT_TOKEN_LABEL_MAX = 60;

export const createAgentTokenSchema = z.object({
  agentId: z.uuid("Unknown agent"),
  scope: agentTokenScopeSchema,
  /** Where it is used ("laptop", "CI"), to tell an agent's tokens apart. */
  label: z.preprocess(
    (value) =>
      typeof value === "string"
        ? value.trim().replace(/\s+/g, " ") || undefined
        : (value ?? undefined),
    z
      .string()
      .max(
        AGENT_TOKEN_LABEL_MAX,
        `Label must be at most ${AGENT_TOKEN_LABEL_MAX} characters`,
      )
      .optional(),
  ),
  /** Not given: it works until it is revoked. */
  expiresInDays: z.preprocess(
    (value) => (value === "" || value === null ? undefined : value),
    z.coerce
      .number("Choose how long it works")
      .int()
      .min(1)
      .max(365, "A token works for a year at most, or without an end")
      .optional(),
  ),
});

export type CreateAgentTokenInput = z.infer<typeof createAgentTokenSchema>;

export const agentIdSchema = z.object({ agentId: z.uuid("Unknown agent") });

export const agentTokenIdSchema = z.object({
  tokenId: z.uuid("Unknown token"),
});

export type AgentTokenIdInput = z.infer<typeof agentTokenIdSchema>;

/**
 * The token itself: "inx_" and 32 random bytes in base64url. The prefix makes a leaked token
 * recognizable, to people and to secret scanners. Only the shape: whether it is valid is the
 * database's answer.
 */
export const agentTokenSchema = z
  .string()
  .regex(/^inx_[A-Za-z0-9_-]{43}$/, "Not an agent token (inx_...)");

// --- What only agents send (MCP tools) ----------------------------------------------------

/**
 * Names one action, so that a retry of it is recognized (docs/06-data-model.md §4.9). At least
 * 8 characters: "1" would collide with the agent's next action.
 */
export const idempotencyKeySchema = z
  .string("idempotencyKey is required")
  .trim()
  .min(8, "idempotencyKey must be at least 8 characters")
  .max(200, "idempotencyKey must be at most 200 characters");

/** An incident id as agents send it. The web app's message is for people following a link. */
export const agentIncidentIdSchema = z.uuid(
  "incidentId must be an incident's id (a UUID), from list_incidents or create_incident",
);

/** An id, or the address people see when they pick an incident or its postmortem. */
const promptIncident = (openOrResolved: string) =>
  z.strictObject({
    incident: z.preprocess(
      (value) =>
        typeof value === "string"
          ? value.trim().replace(/^(incident|postmortem):\/\//i, "") ||
            undefined
          : value,
      z
        .uuid(
          `incident must be an incident's id (a UUID) or its address (incident://...). Leave it out to choose from the ${openOrResolved} incidents.`,
        )
        .optional(),
    ),
  });

/** The prompt investigate_incident. */
export const investigatePromptSchema = promptIncident("open");
/** The prompt write_postmortem (step 6.5). */
export const postmortemPromptSchema = promptIncident("resolved");

/** Which part of a long incident to read (the MCP tool get_incident). */
export const incidentPartSchema = z
  .int("part must be a whole number, starting at 1")
  .min(1, "part must be a whole number, starting at 1")
  .default(1);

/**
 * A time as agents must write it. With a time zone: JavaScript would read "2026-11-30T14:05"
 * in the server's zone. (The browser converts to UTC before sending.) Whether it lies in the
 * future is checked by the service's own schema.
 */
export const agentInstantSchema = z.iso.datetime({
  offset: true,
  error:
    "Use an ISO 8601 time with a time zone, like 2026-11-30T14:05:00Z or 2026-11-30T19:35:00+05:30",
});

// --- Incidents --------------------------------------------------------------------------

// In lifecycle order; the database enum keeps this order, so ORDER BY status follows it.
export const INCIDENT_STATUSES = [
  "investigating",
  "identified",
  "mitigated",
  "resolved",
] as const;

export const incidentStatusSchema = z.enum(INCIDENT_STATUSES, {
  error: `status must be one of ${INCIDENT_STATUSES.join(", ")}`,
});

export type IncidentStatus = z.infer<typeof incidentStatusSchema>;

/**
 * The status moves people with write access may make (docs/06-data-model.md §3.1, step 2.3).
 * Free between the open statuses (forward, skipping, or back after a wrong guess); any open
 * status can be resolved; a resolved incident can only be reopened as `investigating`.
 * Staying on the same status is always fine (a no-op). Data only: `core` enforces it, with
 * extra limits for agents.
 */
export const STATUS_TRANSITIONS: Record<
  IncidentStatus,
  readonly IncidentStatus[]
> = {
  investigating: ["identified", "mitigated", "resolved"],
  identified: ["investigating", "mitigated", "resolved"],
  mitigated: ["investigating", "identified", "resolved"],
  resolved: ["investigating"],
};

/** The current status and the ones it may move to, in lifecycle order (for a status picker). */
export function statusChoices(from: IncidentStatus): IncidentStatus[] {
  return INCIDENT_STATUSES.filter(
    (s) => s === from || STATUS_TRANSITIONS[from].includes(s),
  );
}

export const INCIDENT_TITLE_MAX = 200;
// Generous, since agents paste logs into descriptions, but bounded so one request cannot
// store megabytes.
export const INCIDENT_DESCRIPTION_MAX = 20_000;
export const INCIDENT_PAGE_SIZE_MAX = 100;
// Starting a little in the future is allowed, for clocks that disagree by a few seconds.
const START_CLOCK_SKEW_MS = 60_000;

/** "" (an empty form field) means "not given". */
const blankToUndefined = (value: unknown) =>
  value === "" || value === null ? undefined : value;

const incidentTitleSchema = z
  .string("Enter a title")
  .trim()
  .min(1, "Enter a title")
  .max(
    INCIDENT_TITLE_MAX,
    `Title must be at most ${INCIDENT_TITLE_MAX} characters`,
  );

const incidentDescriptionSchema = z
  .string()
  // Browsers submit text areas with \r\n line breaks, agents with \n: store one kind.
  .overwrite((s) => s.replace(/\r\n?/g, "\n"))
  .trim()
  .max(
    INCIDENT_DESCRIPTION_MAX,
    `Description must be at most ${INCIDENT_DESCRIPTION_MAX} characters`,
  );

export const incidentIdSchema = z.object({
  incidentId: z.uuid("Unknown incident"),
});

export type IncidentIdInput = z.infer<typeof incidentIdSchema>;

export const createIncidentSchema = z.object({
  title: incidentTitleSchema,
  description: incidentDescriptionSchema.default(""),
  severity: severitySchema,
  // When it began, which can be before it was recorded. Not given: now. An ISO string (from
  // agents and the browser) or a Date.
  startedAt: z.preprocess(
    blankToUndefined,
    z.coerce
      .date("Enter a valid start time")
      .refine(
        (d) => d.getTime() <= Date.now() + START_CLOCK_SKEW_MS,
        "Start time can't be in the future",
      )
      .optional(),
  ),
});

export type CreateIncidentInput = z.input<typeof createIncidentSchema>;

/** Only the fields present are changed; the others keep their current value. */
export const updateIncidentSchema = z
  .object({
    incidentId: z.uuid("Unknown incident"),
    title: incidentTitleSchema.optional(),
    description: incidentDescriptionSchema.optional(),
    severity: severitySchema.optional(),
    status: incidentStatusSchema.optional(),
    // null (or "" from a form's "nobody" option) removes the commander.
    commanderId: z.preprocess(
      (v) => (v === "" ? null : v),
      z.uuid("Unknown member").nullable().optional(),
    ),
  })
  .refine(
    ({ incidentId: _, ...changes }) =>
      Object.values(changes).some((v) => v !== undefined),
    "Nothing to change",
  );

export type UpdateIncidentInput = z.input<typeof updateIncidentSchema>;

// --- Audit log (step 7.2) -----------------------------------------------------------------------
// Every call an agent makes to the MCP server: a tool, a resource it read, a prompt.

export const AUDIT_KINDS = ["tool", "resource", "prompt"] as const;
export type AuditKind = (typeof AUDIT_KINDS)[number];

/**
 * replayed: an idempotency key used before, so nothing new was written. limited: over the rate
 * limit, recorded once a minute at most.
 */
export const AUDIT_OUTCOMES = ["ok", "replayed", "error", "limited"] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export const auditLogSchema = z.object({
  agentId: z.preprocess(blankToUndefined, z.uuid("Unknown agent").optional()),
  name: z.preprocess(blankToUndefined, z.string().max(100).optional()),
  outcome: z.preprocess(blankToUndefined, z.enum(AUDIT_OUTCOMES).optional()),
  // The last entry of the page before: only older ones.
  before: z.preprocess(blankToUndefined, z.uuid("Unknown entry").optional()),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

// --- Approvals (step 7.1) -----------------------------------------------------------------------
// What an agent may ask for but not do. A person approves it, and core then does it.

export const APPROVAL_ACTIONS = [
  "resolve_incident",
  "reopen_incident",
] as const;
export type ApprovalAction = (typeof APPROVAL_ACTIONS)[number];

/** The status each action leads to. */
export const APPROVAL_TARGET: Record<ApprovalAction, IncidentStatus> = {
  resolve_incident: "resolved",
  reopen_incident: "investigating",
};

/** superseded: nobody decided, but the incident was resolved or reopened meanwhile. */
export const APPROVAL_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "superseded",
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const APPROVAL_REASON_MAX = 1_000;
export const APPROVAL_NOTE_MAX = 1_000;

/** An agent's status change. `reason` is for the person who decides, when one has to. */
export const changeStatusSchema = z.object({
  incidentId: z.uuid("Unknown incident"),
  status: incidentStatusSchema,
  reason: z.preprocess(
    blankToUndefined,
    z
      .string("reason must be text")
      .trim()
      .max(
        APPROVAL_REASON_MAX,
        `reason must be at most ${APPROVAL_REASON_MAX} characters`,
      )
      .optional(),
  ),
});

export const decideApprovalSchema = z.object({
  approvalId: z.uuid("Unknown request"),
  decision: z.enum(["approved", "rejected"]),
  // Why not, for the agent. Only kept with a rejection.
  note: z.preprocess(
    blankToUndefined,
    z
      .string()
      .trim()
      .max(
        APPROVAL_NOTE_MAX,
        `The note must be at most ${APPROVAL_NOTE_MAX} characters`,
      )
      .optional(),
  ),
});

/** One value or several: `?status=a` and `?status=a&status=b` both work. */
const oneOrMany = <T extends z.ZodType>(item: T) =>
  z.preprocess(
    (v) => (v === undefined || v === "" ? undefined : [v].flat()),
    z.array(item).optional(),
  );

export const listIncidentsSchema = z.object({
  status: oneOrMany(incidentStatusSchema),
  severity: oneOrMany(severitySchema),
  // Keyword search over title and description. Blank means no search.
  q: z.preprocess(
    blankToUndefined,
    z
      .string()
      .trim()
      .max(200, "Search must be at most 200 characters")
      .optional(),
  ),
  // From the previous page's `nextCursor`.
  cursor: z.preprocess(blankToUndefined, z.string().max(200).optional()),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(
      INCIDENT_PAGE_SIZE_MAX,
      `limit must be at most ${INCIDENT_PAGE_SIZE_MAX}`,
    )
    .default(50),
});

export type ListIncidentsInput = z.input<typeof listIncidentsSchema>;

/** The same list by page number, for people. Agents page with the cursor above. */
export const INCIDENT_SORTS = [
  "started",
  "title",
  "severity",
  "status",
  "commander",
  "duration",
] as const;
export type IncidentSort = (typeof INCIDENT_SORTS)[number];
export type SortOrder = "asc" | "desc";

/** The commander filter's value for incidents that have none. */
export const NO_COMMANDER = "none";

export const incidentPageSchema = listIncidentsSchema
  .omit({ cursor: true })
  .extend({
    page: z.coerce.number().int().min(1).default(1),
    commander: z.union([z.literal(NO_COMMANDER), z.uuid()]).optional(),
    sort: z.enum(INCIDENT_SORTS).default("started"),
    order: z.enum(["asc", "desc"]).default("desc"),
  });

/**
 * The words of a search as people type it, to find parts of words and to highlight them. Not
 * `plain`: it uses quotes or -word, whose meaning only the full-text search knows.
 */
export function searchWords(q: string): { words: string[]; plain: boolean } {
  const parts = q.trim().split(/\s+/).filter(Boolean);
  return {
    words: parts
      .filter((part) => !part.startsWith("-"))
      .map((part) => part.replaceAll('"', ""))
      .filter(Boolean)
      .slice(0, 10),
    plain: !q.includes('"') && !parts.some((part) => part.startsWith("-")),
  };
}

export type IncidentPageInput = z.input<typeof incidentPageSchema>;

// --- Action items -------------------------------------------------------------------------

export const ACTION_ITEM_TITLE_MAX = 200;

const actionItemTitleSchema = z
  .string("Enter a title")
  .trim()
  .min(1, "Enter a title")
  .max(
    ACTION_ITEM_TITLE_MAX,
    `Title must be at most ${ACTION_ITEM_TITLE_MAX} characters`,
  );

/**
 * A calendar day, "2026-11-19" (no time, so no time zone). z.iso.date() rejects impossible
 * days like 2026-02-30; the year range catches typos like 0226 or 20266.
 */
const dueDateSchema = z.iso
  .date("Enter a valid date")
  .refine((d) => d >= "2000-01-01" && d <= "2100-12-31", {
    message: "Enter a date between 2000 and 2100",
  });

/** "" (a form's empty field or "nobody" option) means "none": clears the value. */
const blankToNull = (value: unknown) => (value === "" ? null : value);

export const actionItemIdSchema = z.object({
  actionItemId: z.uuid("Unknown action item"),
});

export type ActionItemIdInput = z.infer<typeof actionItemIdSchema>;

export const createActionItemSchema = z.object({
  incidentId: z.uuid("Unknown incident"),
  title: actionItemTitleSchema,
  ownerId: z.preprocess(
    blankToNull,
    z.uuid("Unknown member").nullable().optional(),
  ),
  dueDate: z.preprocess(blankToNull, dueDateSchema.nullable().optional()),
});

export type CreateActionItemInput = z.input<typeof createActionItemSchema>;

/** Only the fields present are changed; null (or "") clears the owner or the due date. */
export const updateActionItemSchema = z
  .object({
    actionItemId: z.uuid("Unknown action item"),
    title: actionItemTitleSchema.optional(),
    ownerId: z.preprocess(
      blankToNull,
      z.uuid("Unknown member").nullable().optional(),
    ),
    dueDate: z.preprocess(blankToNull, dueDateSchema.nullable().optional()),
  })
  .refine(
    ({ actionItemId: _, ...changes }) =>
      Object.values(changes).some((v) => v !== undefined),
    "Nothing to change",
  );

export type UpdateActionItemInput = z.input<typeof updateActionItemSchema>;

/**
 * Done or not done, said explicitly. Not a toggle: a double click (or an agent retrying)
 * sends the same value twice and gets the same result, instead of flipping it back.
 */
export const setActionItemDoneSchema = z.object({
  actionItemId: z.uuid("Unknown action item"),
  done: z.preprocess(
    (v) => (v === "true" ? true : v === "false" ? false : v),
    z.boolean("done must be true or false"),
  ),
});

export type SetActionItemDoneInput = z.input<typeof setActionItemDoneSchema>;

// --- Timeline events and findings (step 2.2) ----------------------------------------------

/** One kind of line break (browsers send \r\n, agents \n), trimmed, between min and max. */
const multilineText = (label: string, min: number, max: number) =>
  z
    .string(`Enter ${label}`)
    .overwrite((s) => s.replace(/\r\n?/g, "\n"))
    .trim()
    .min(min, `Enter ${label}`)
    .max(
      max,
      `${label[0]?.toUpperCase()}${label.slice(1)} must be at most ${max} characters`,
    );

/** An instant that has already happened (a minute of clock skew allowed). Blank: not given. */
const pastInstant = (label: string) =>
  z.preprocess(
    blankToUndefined,
    z.coerce
      .date(`Enter a valid ${label}`)
      .refine(
        (d) => d.getTime() <= Date.now() + START_CLOCK_SKEW_MS,
        `${label[0]?.toUpperCase()}${label.slice(1)} can't be in the future`,
      )
      .optional(),
  );

export const TIMELINE_EVENT_TYPES = [
  "detection",
  "action",
  "finding",
  "communication",
] as const;

export const timelineEventTypeSchema = z.enum(TIMELINE_EVENT_TYPES, {
  error: `eventType must be one of ${TIMELINE_EVENT_TYPES.join(", ")}`,
});

export type TimelineEventType = z.infer<typeof timelineEventTypeSchema>;

export const TIMELINE_EVENT_BODY_MAX = 5_000;

const timelineEventBodySchema = multilineText(
  "what happened",
  1,
  TIMELINE_EVENT_BODY_MAX,
);

export const timelineEventIdSchema = z.object({
  timelineEventId: z.uuid("Unknown timeline event"),
});

export type TimelineEventIdInput = z.infer<typeof timelineEventIdSchema>;

export const addTimelineEventSchema = z.object({
  /**
   * Chosen by the browser (step 4.7), so sending the same event again (a retry after a lost
   * answer, an offline outbox replayed) finds the first one instead of adding a second.
   */
  id: z.uuid("The event's id must be a UUID").optional(),
  incidentId: z.uuid("Unknown incident"),
  // When it happened, which can be before the incident started (the deploy that caused it).
  // Not given: now. An ISO string (agents, and the browser after converting local time).
  occurredAt: pastInstant("time"),
  eventType: timelineEventTypeSchema,
  body: timelineEventBodySchema,
});

export type AddTimelineEventInput = z.input<typeof addTimelineEventSchema>;

/** Only the fields present are changed. A blank time means "unchanged", not "now". */
export const updateTimelineEventSchema = z
  .object({
    timelineEventId: z.uuid("Unknown timeline event"),
    occurredAt: pastInstant("time"),
    eventType: timelineEventTypeSchema.optional(),
    body: timelineEventBodySchema.optional(),
  })
  .refine(
    ({ timelineEventId: _, ...changes }) =>
      Object.values(changes).some((v) => v !== undefined),
    "Nothing to change",
  );

export type UpdateTimelineEventInput = z.input<
  typeof updateTimelineEventSchema
>;

// --- Timeline extraction (step 6.2) -------------------------------------------------------

/** About 15,000 tokens: an hour of chat or a focused piece of a log, not a whole log file. */
export const EXTRACTION_TEXT_MAX = 50_000;
export const EXTRACTION_LINES_MAX = 2_000;

function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

export const extractTimelineSchema = z.object({
  incidentId: z.uuid("Unknown incident"),
  text: multilineText(
    "the text to read events from",
    1,
    EXTRACTION_TEXT_MAX,
  ).refine(
    (text) => text.split("\n").length <= EXTRACTION_LINES_MAX,
    `The text must be at most ${EXTRACTION_LINES_MAX} lines. Paste the part around the incident`,
  ),
  /** Where times written without a zone were recorded: an IANA name such as Asia/Kolkata. */
  timeZone: z.string().refine(isTimeZone, "Choose a time zone"),
});

export type ExtractTimelineInput = z.input<typeof extractTimelineSchema>;

/**
 * A possible timeline event read from pasted text. Nothing is saved until a person accepts it;
 * then it is added like any other event. Dates as JSON carries them.
 */
export interface TimelineProposal {
  /** null: the text gives no usable time, so the person must. */
  occurredAt: string | null;
  eventType: TimelineEventType;
  body: string;
  /** The lines it came from, cut from the pasted text itself (never the model's copy). */
  source: string;
  firstLine: number;
  lastLine: number;
}

/** What a finding claims: a possible cause, or the cause. */
export const FINDING_KINDS = ["hypothesis", "root_cause"] as const;

export const findingKindSchema = z.enum(FINDING_KINDS, {
  error: `kind must be one of ${FINDING_KINDS.join(", ")}`,
});

export type FindingKind = z.infer<typeof findingKindSchema>;

/** Three words, not a number: people agree on "high", not on 72 vs 75. */
export const FINDING_CONFIDENCES = ["low", "medium", "high"] as const;

export const findingConfidenceSchema = z.enum(FINDING_CONFIDENCES, {
  error: `confidence must be one of ${FINDING_CONFIDENCES.join(", ")}`,
});

export type FindingConfidence = z.infer<typeof findingConfidenceSchema>;

export const FINDING_STATEMENT_MAX = 1_000;
// Log excerpts and links, so generous like an incident description.
export const FINDING_EVIDENCE_MAX = 20_000;

const findingStatementSchema = multilineText(
  "the finding",
  1,
  FINDING_STATEMENT_MAX,
);
const findingEvidenceSchema = multilineText(
  "evidence",
  0,
  FINDING_EVIDENCE_MAX,
);

export const findingIdSchema = z.object({
  findingId: z.uuid("Unknown finding"),
});

export type FindingIdInput = z.infer<typeof findingIdSchema>;

export const addFindingSchema = z.object({
  incidentId: z.uuid("Unknown incident"),
  kind: findingKindSchema,
  statement: findingStatementSchema,
  // Required, so an agent has to say how sure it is.
  confidence: findingConfidenceSchema,
  evidence: findingEvidenceSchema.default(""),
});

export type AddFindingInput = z.input<typeof addFindingSchema>;

/** Only the fields present are changed; "" clears the evidence. */
export const updateFindingSchema = z
  .object({
    findingId: z.uuid("Unknown finding"),
    kind: findingKindSchema.optional(),
    statement: findingStatementSchema.optional(),
    confidence: findingConfidenceSchema.optional(),
    evidence: findingEvidenceSchema.optional(),
  })
  .refine(
    ({ findingId: _, ...changes }) =>
      Object.values(changes).some((v) => v !== undefined),
    "Nothing to change",
  );

export type UpdateFindingInput = z.input<typeof updateFindingSchema>;

// --- Solutions (step 5.1) -----------------------------------------------------------------------
// A known fix: what it looked like, why it happened, what fixed it. Recorded by people (web) and
// agents (record_solution), found again by search (5.2 to 5.5).

export const SOLUTION_TITLE_MAX = 200;
// Symptoms, root cause and fix each: room for log excerpts and steps, bounded like a description.
export const SOLUTION_TEXT_MAX = 10_000;
export const SOLUTION_LINK_MAX = 2_000;
export const SOLUTION_TAGS_MAX = 10;
export const SOLUTION_TAG_MAX = 32;
const TAG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

const solutionTitleSchema = z
  .string("Enter a title")
  .trim()
  .min(1, "Enter a title")
  .max(
    SOLUTION_TITLE_MAX,
    `Title must be at most ${SOLUTION_TITLE_MAX} characters`,
  );
const symptomsSchema = multilineText("the symptoms", 1, SOLUTION_TEXT_MAX);
// Optional: a fix that works while the cause is unknown ("restart the worker") is still worth keeping.
const rootCauseSchema = multilineText("the root cause", 0, SOLUTION_TEXT_MAX);
const fixSchema = multilineText("the fix", 1, SOLUTION_TEXT_MAX);

/** Only http and https: the link is shown as a link, and javascript: or data: would run. */
const httpUrlSchema = z.url({ protocol: /^https?$/ });

/** A commit or pull request URL, or "" for none. */
const solutionLinkSchema = z
  .string("link must be text")
  .trim()
  .max(
    SOLUTION_LINK_MAX,
    `Link must be at most ${SOLUTION_LINK_MAX} characters`,
  )
  .refine(
    (s) => s === "" || httpUrlSchema.safeParse(s).success,
    "Link must be an http or https address, like https://github.com/acme/api/pull/42",
  );

/**
 * Tags as a list (agents) or "pool, Postgres" (a form field). Stored lower-case, without
 * repeats or blanks, so "Postgres" and "postgres" are one tag.
 */
const solutionTagsSchema = z.preprocess(
  (value) => {
    const list = typeof value === "string" ? value.split(",") : value;
    if (!Array.isArray(list)) return list;
    const tags = list
      .map((t) => (typeof t === "string" ? t.trim().toLowerCase() : t))
      .filter((t) => t !== "");
    return [...new Set(tags)];
  },
  z
    .array(
      z
        .string("Each tag must be text")
        .max(
          SOLUTION_TAG_MAX,
          `Each tag must be at most ${SOLUTION_TAG_MAX} characters`,
        )
        .regex(
          TAG_PATTERN,
          "Tags use letters, digits and dashes only, like connection-pool",
        ),
      "tags must be a list of words",
    )
    .max(SOLUTION_TAGS_MAX, `At most ${SOLUTION_TAGS_MAX} tags`),
);

export const solutionIdSchema = z.object({
  solutionId: z.uuid("Unknown solution"),
});

export type SolutionIdInput = z.infer<typeof solutionIdSchema>;

export const recordSolutionSchema = z.object({
  // The incident it solved. People may leave it out (a known fix written up later); agents
  // must give it (core checks), so their solution shows on the incident they worked on.
  incidentId: z.preprocess(
    blankToUndefined,
    z.uuid("Unknown incident").optional(),
  ),
  title: solutionTitleSchema,
  symptoms: symptomsSchema,
  rootCause: rootCauseSchema.default(""),
  fix: fixSchema,
  link: solutionLinkSchema.default(""),
  tags: solutionTagsSchema.default([]),
});

export type RecordSolutionInput = z.input<typeof recordSolutionSchema>;

/** Only the fields present are changed. incidentId null (or "") unlinks the incident. */
export const updateSolutionSchema = z
  .object({
    solutionId: z.uuid("Unknown solution"),
    incidentId: z
      .preprocess(
        (value) => (value === "" ? null : value),
        z.uuid("Unknown incident").nullable(),
      )
      .optional(),
    title: solutionTitleSchema.optional(),
    symptoms: symptomsSchema.optional(),
    rootCause: rootCauseSchema.optional(),
    fix: fixSchema.optional(),
    link: solutionLinkSchema.optional(),
    tags: solutionTagsSchema.optional(),
  })
  .refine(
    ({ solutionId: _, ...changes }) =>
      Object.values(changes).some((v) => v !== undefined),
    "Nothing to change",
  );

export type UpdateSolutionInput = z.input<typeof updateSolutionSchema>;

export const SOLUTION_PAGE_SIZE = 50;

/** The workspace's solutions, newest first; `cursor` is the last id of the previous page. */
export const listSolutionsSchema = z.object({
  cursor: z.preprocess(
    blankToUndefined,
    z.uuid("This page link is invalid. Go back to the first page.").optional(),
  ),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100, "limit must be at most 100")
    .default(SOLUTION_PAGE_SIZE),
});

export type ListSolutionsInput = z.input<typeof listSolutionsSchema>;

export const SOLUTION_SORTS = [
  "created",
  "title",
  "incident",
  "used",
  "author",
] as const;
export type SolutionSort = (typeof SOLUTION_SORTS)[number];

const solutionFilters = {
  q: z.string().trim().max(200, "Search for at most 200 characters").optional(),
  /** Any of these. */
  tags: z.array(z.string().max(SOLUTION_TAG_MAX)).max(20).default([]),
  writers: z
    .array(z.enum(["human", "agent"]))
    .max(2)
    .default([]),
};

/** The web list (step U.8): numbered pages, any order, and a search that finds parts of words. */
export const solutionPageSchema = z.object({
  ...solutionFilters,
  sort: z.enum(SOLUTION_SORTS).default("created"),
  order: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type SolutionPageInput = z.input<typeof solutionPageSchema>;

/** What the list's search does not find by its words, but by its meaning. */
export const similarSolutionsSchema = z.object({
  ...solutionFilters,
  q: z.string().trim().min(1).max(200),
});

export const SOLUTION_SEARCH_MAX = 500;
export const SOLUTION_SEARCH_LIMIT_MAX = 50;

/**
 * A keyword search (step 5.2): words, "a phrase", or -word to leave out (web search syntax).
 * Every word must match, so a few distinctive ones work best. The best matches come first; there
 * are no further pages (ranked pages shift whenever a solution changes).
 */
export const searchSolutionsSchema = z.object({
  q: z
    .string("Enter words to search for")
    .trim()
    .min(1, "Enter words to search for")
    .max(
      SOLUTION_SEARCH_MAX,
      `Search for at most ${SOLUTION_SEARCH_MAX} characters: a few distinctive words, like the error code, work best`,
    ),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(
      SOLUTION_SEARCH_LIMIT_MAX,
      `limit must be at most ${SOLUTION_SEARCH_LIMIT_MAX}`,
    )
    .default(10),
});

export type SearchSolutionsInput = z.input<typeof searchSolutionsSchema>;

/**
 * Incidents like one (step 5.4): by an incident's id (its meaning), or by words describing a
 * problem (keywords and meaning). Exactly one of the two.
 */
export const searchSimilarIncidentsSchema = z
  .object({
    incidentId: z.uuid("incidentId must be an incident id (a UUID)").optional(),
    q: searchSolutionsSchema.shape.q.optional(),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(20, "limit must be at most 20")
      .default(5),
  })
  .refine((v) => (v.incidentId === undefined) !== (v.q === undefined), {
    path: ["incidentId"],
    message:
      "Give incidentId (incidents like that one) or q (words describing the problem), not both.",
  });
export type SearchSimilarIncidentsInput = z.input<
  typeof searchSimilarIncidentsSchema
>;

/** A solution used on an incident (step 5.5): counted once per incident. */
export const solutionUseSchema = z.object({
  solutionId: z.uuid("Unknown solution"),
  incidentId: z.uuid("Unknown incident"),
});
export type SolutionUseInput = z.infer<typeof solutionUseSchema>;

// --- Shared documents (step 4.1) ----------------------------------------------------------
// Free text edited together (Yjs, through apps/realtime). The name is what a browser asks
// the realtime server for, and it says where the document is stored: with the workspace in
// it, every query can filter by workspace_id. The postmortem (step 6.3) adds a second kind.

export const DOCUMENT_KINDS = ["notes", "postmortem"] as const;

export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export interface DocumentRef {
  workspaceId: string;
  incidentId: string;
  kind: DocumentKind;
}

/** `<workspaceId>/incidents/<incidentId>/<kind>`, ids in lower case. */
export function documentName({
  workspaceId,
  incidentId,
  kind,
}: DocumentRef): string {
  return `${workspaceId.toLowerCase()}/incidents/${incidentId.toLowerCase()}/${kind}`;
}

const documentNameParts = z.tuple([
  z.uuid(),
  z.literal("incidents"),
  z.uuid(),
  z.enum(DOCUMENT_KINDS),
]);

/**
 * The document a name refers to, or `undefined` if it is not a document name. Only the exact
 * form `documentName` builds is accepted: the realtime server keeps one copy per name, so
 * `ABC…` and `abc…` would be two copies of one stored row, each saving over the other.
 */
export function parseDocumentName(name: string): DocumentRef | undefined {
  const parsed = documentNameParts.safeParse(name.split("/"));
  if (!parsed.success) return undefined;
  const [workspaceId, , incidentId, kind] = parsed.data;
  const ref = { workspaceId, incidentId, kind };
  return documentName(ref) === name ? ref : undefined;
}

/**
 * The Y.XmlFragment inside every shared document that the editor (Tiptap) is bound to, step 4.3.
 * Step 4.1's test page kept plain text in a Y.Text named "notes"; that text is not carried
 * over (there was no production data), and a different name avoids a clash of types.
 */
export const DOCUMENT_FIELD = "content";

/**
 * The most an editor lets one document grow to, in ProseMirror positions (about one per
 * character, plus two per paragraph or list item). 200,000 is far more than any incident's
 * notes, and keeps every change well under the realtime server's 2 MB message limit.
 */
export const DOCUMENT_MAX_SIZE = 200_000;

/**
 * The postmortem's sections (step 6.3), in order. Each is its own Y.XmlFragment, named `field`,
 * inside the one postmortem document: headings are drawn by the page, so nobody can delete or
 * double one, an empty document needs no first content (two people opening it at once would
 * both add it), and a job can write one section without searching for it (6.4, 6.5).
 * Never rename a `field`: the text saved under the old name would no longer be shown.
 */
export const POSTMORTEM_SECTIONS = [
  {
    field: "summary",
    title: "Summary",
    hint: "What happened, in a few sentences, for someone who was not there.",
  },
  {
    field: "impact",
    title: "Impact",
    hint: "Who was affected, how badly and for how long.",
  },
  {
    field: "timelineHighlights",
    title: "Timeline highlights",
    hint: "The moments that mattered, each linked to its event.",
  },
  {
    field: "rootCauses",
    title: "Root cause candidates",
    hint: "What caused it, or may have, and the evidence.",
  },
  {
    field: "wentWell",
    title: "What went well",
    hint: "What helped, and is worth keeping.",
  },
  {
    field: "wentPoorly",
    title: "What went poorly",
    hint: "What slowed the response down or made it worse.",
  },
  {
    field: "actionItems",
    title: "Action items",
    hint: "What will change so it does not happen again. Track each one as an action item on the incident too.",
  },
] as const;

export type PostmortemField = (typeof POSTMORTEM_SECTIONS)[number]["field"];

export const POSTMORTEM_FIELDS = POSTMORTEM_SECTIONS.map(
  ({ field }) => field,
) as [PostmortemField, ...PostmortemField[]];

const postmortemFieldSchema = z.enum(
  POSTMORTEM_FIELDS,
  `section must be one of ${POSTMORTEM_FIELDS.join(", ")}`,
);

/** Asking for an AI draft: of every empty section, or of one, replacing its text (step 6.5). */
export const draftPostmortemSchema = z.object({
  section: postmortemFieldSchema.optional(),
});

/** The longest postmortem that can be published, as plain text: seven full sections fit. */
export const PUBLISHED_POSTMORTEM_MAX = 300_000;

/** What the person sees as published: 0 for nothing. Refused if it is another by now. */
const publishedVersionSchema = z.coerce.number().int().min(0);

/** `body`: the text the person sees (postmortemBody), so nothing else is published. */
export const publishPostmortemSchema = z.object({
  incidentId: z.uuid("incidentId must be a UUID"),
  version: publishedVersionSchema,
  body: z.string(),
});

export const unpublishPostmortemSchema = z.object({
  incidentId: z.uuid("incidentId must be a UUID"),
  version: publishedVersionSchema,
});

/**
 * The postmortem's two marks, as they are saved: attributes on the text in the Yjs document,
 * `eventRef: { eventId }` and `aiGenerated: {}`. The editor and the draft job both write them.
 */
export const EVENT_REF_MARK = "eventRef";
export const AI_GENERATED_MARK = "aiGenerated";

/**
 * A Y.Map in the postmortem document, field → `PostmortemDraft`: the sections an AI draft is
 * being written into (step 6.4), and those where the last one failed (6.5). In the document, so
 * every page shows it, also one opened later, and so a job that starts again after a crash knows
 * which text is unfinished.
 */
export const POSTMORTEM_DRAFTS = "drafts";

/**
 * `unavailable`: the model did not answer or stopped halfway, so trying again can help;
 * `misconfigured`: the key, credits or model were refused, so it cannot.
 */
export type DraftFailure = "unavailable" | "misconfigured";

export type PostmortemDraft =
  /**
   * Being written since `startedAt` (milliseconds). `replaces`: the section has text, which stays
   * until the new text is complete; without it, the text shows as it is written.
   */
  | { startedAt: number; replaces: boolean }
  /** The last draft failed. `replaces`: the section had text, and still has it. */
  | { failed: DraftFailure; replaces: boolean };
/** A draft older than this was interrupted: pages stop waiting for it. Longer than one can take. */
export const POSTMORTEM_DRAFT_STALE_MS = 150_000;

// Suggestions (step 6.5): text an agent proposes for a section. A row, since agents never write
// into the document; a person adds it to the section, or dismisses it.
export const POSTMORTEM_SUGGESTION_STATUSES = [
  "pending",
  "accepted",
  "dismissed",
] as const;
export type PostmortemSuggestionStatus =
  (typeof POSTMORTEM_SUGGESTION_STATUSES)[number];

export const POSTMORTEM_SUGGESTION_MAX = 5_000;

export const suggestPostmortemSectionSchema = z.object({
  incidentId: z.uuid("Unknown incident"),
  section: postmortemFieldSchema,
  text: z
    .string("text is required")
    .trim()
    .min(1, "text is required")
    .max(
      POSTMORTEM_SUGGESTION_MAX,
      `text must be at most ${POSTMORTEM_SUGGESTION_MAX} characters`,
    ),
});

/** A suggestion's text, read into blocks: plain text and links to events, never HTML. */
export type SuggestionPiece =
  | { type: "text"; text: string }
  | { type: "event"; eventId: string };
export interface SuggestionBlock {
  type: "paragraph" | "bullet";
  pieces: SuggestionPiece[];
}

// The space before it goes too: what shows in its place brings its own.
const SUGGESTION_MARKER = /\s*\[\[evt:([^\]\n]*)\]\]/g;

/** What is inside the `[[evt:...]]` markers of a suggestion's text, one entry per id. */
export function suggestionEventIds(text: string): string[] {
  return [...text.matchAll(SUGGESTION_MARKER)].flatMap(([, inside = ""]) =>
    markerIds(inside),
  );
}

const markerIds = (inside: string) =>
  inside.split(",").map((id) => id.replace(/^\s*(evt:)?/, "").trim());

/** One block per line; a line that starts with "- " is a bullet. */
export function suggestionBlocks(text: string): SuggestionBlock[] {
  const blocks: SuggestionBlock[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const bullet = /^[-*•]\s+/.exec(line);
    const body = bullet ? line.slice(bullet[0].length) : line;
    const pieces: SuggestionPiece[] = [];
    let from = 0;
    const add = (value: string) => {
      if (value) pieces.push({ type: "text", text: value });
    };
    for (const marker of body.matchAll(SUGGESTION_MARKER)) {
      add(body.slice(from, marker.index));
      from = marker.index + marker[0].length;
      for (const eventId of markerIds(marker[1] ?? "")) {
        pieces.push({ type: "event", eventId });
      }
    }
    add(body.slice(from));
    blocks.push({ type: bullet ? "bullet" : "paragraph", pieces });
  }
  return blocks;
}

export const decideSuggestionSchema = z.object({
  suggestionId: z.uuid("Unknown suggestion"),
  decision: z.enum(["accepted", "dismissed"]),
});

/** Like DOCUMENT_MAX_SIZE, for one postmortem section: seven of them stay near that total. */
export const POSTMORTEM_SECTION_MAX_SIZE = 30_000;

/** What the realtime server puts in each awareness state, from the checked session (4.3). */
export interface AwarenessUser {
  id: string;
  name: string;
  color: string;
}

/**
 * Cursor colours: dark enough for white label text (WCAG AA, 4.5:1), distinct from each other.
 * Tailwind's 700 shades.
 */
const USER_COLORS = [
  "#b91c1c",
  "#c2410c",
  "#a16207",
  "#15803d",
  "#0f766e",
  "#0369a1",
  "#1d4ed8",
  "#6d28d9",
  "#a21caf",
  "#be185d",
] as const;

/** A person's cursor colour: always the same for the same user, on every page and server. */
export function userColor(userId: string): string {
  let hash = 0;
  for (const char of userId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return USER_COLORS[hash % USER_COLORS.length] as string;
}

// --- Presence (step 4.4) ----------------------------------------------------------------------
// Who has this incident open now, from the awareness states of its notes document. Each tab
// repeats its state every 15 s; a state not heard from for 30 s is dropped, so a closed laptop
// leaves by itself. The `user` part is written by the realtime server (4.3), never trusted from
// the browser.

const awarenessUserSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  color: z.string(),
});

export interface PresentPerson extends AwarenessUser {
  /** How many of this person's tabs are open here. */
  tabs: number;
  /** The person looking at the list. */
  you: boolean;
}

/** You first, then by name. */
function byPresence(a: PresentPerson, b: PresentPerson): number {
  if (a.you !== b.you) return a.you ? -1 : 1;
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

/**
 * The people behind a document's awareness states (Yjs client id → state), one entry per
 * person however many tabs they have. States without a valid `user` are skipped.
 */
export function peopleHere(
  states: Iterable<[number, unknown]>,
  myUserId: string,
): PresentPerson[] {
  const people = new Map<string, PresentPerson>();
  for (const [, state] of states) {
    const parsed = awarenessUserSchema.safeParse(
      (state as { user?: unknown } | null)?.user,
    );
    if (!parsed.success) continue;
    const { id, name, color } = parsed.data;
    const known = people.get(id);
    if (known) {
      known.tabs += 1;
      continue;
    }
    people.set(id, {
      id,
      name: name.trim() || "Someone",
      color,
      tabs: 1,
      you: id === myUserId,
    });
  }
  return [...people.values()].sort(byPresence);
}

export interface ShownPerson extends PresentPerson {
  /** When they stopped being here, if they did: still shown until the grace period ends. */
  leftAt?: number;
}

/**
 * The list to show: everyone here now, plus anyone who left less than `graceMs` ago. A reload
 * leaves and comes back within a second; without this the list would flicker on every reload.
 */
export function keepRecentlyLeft(
  shown: ShownPerson[],
  here: PresentPerson[],
  now: number,
  graceMs: number,
): ShownPerson[] {
  const result: ShownPerson[] = [...here];
  const present = new Set(here.map((person) => person.id));
  for (const person of shown) {
    if (present.has(person.id)) continue;
    const leftAt = person.leftAt ?? now;
    if (now - leftAt < graceMs) result.push({ ...person, leftAt });
  }
  return result.sort(byPresence);
}

/** What the web app is asked for before opening a document (step 4.2). */
export const documentTokenSchema = z.object({
  incidentId: z.uuid("Not an incident id"),
  kind: z.enum(DOCUMENT_KINDS),
});

export type DocumentTokenInput = z.input<typeof documentTokenSchema>;

/**
 * Why the realtime server refused to open a document, or closed it later. The client receives
 * it as the reason of `authenticationFailed` (when opening) or of `close` (an open document).
 */
export const DOCUMENT_REFUSALS = {
  /**
   * Not a document name, its incident does not exist (in that workspace), or the person is not
   * (or no longer) a member there: the same answer for all, as for any other workspace's data.
   * Stop.
   */
  notFound: "not-found",
  /** The server could not load it or check access (database down). Ask again later. */
  unavailable: "unavailable",
  /** No token, a changed one, an expired one, or one for another document. Ask again. */
  invalidToken: "invalid-token",
  /** The login session behind the token ended (logged out, or expired). Sign in again. */
  signedOut: "signed-out",
  /**
   * Only for an open document: what the person may do changed (their role, or a postmortem whose
   * incident was resolved or reopened). Reconnect to get the new access.
   */
  roleChanged: "role-changed",
} as const;

// --- Live row events (step 4.5) ----------------------------------------------------------------
// After a write commits, core publishes the row to Redis; apps/realtime relays it to everyone
// with the incident open, as a Hocuspocus stateless message; the page puts it in its cache.
// A hint, not the truth: a message can be lost (a crash between commit and publish, Redis
// down), so pages also refetch on reconnect, on focus and when told to ("resync").

export const ROW_ENTITIES = [
  "incident",
  "timelineEvent",
  "finding",
  "actionItem",
  // On the channel of the incident it is linked to (step 5.1); an unlinked one is on none.
  "solution",
  // An agent's text for a postmortem section (step 6.5).
  "postmortemSuggestion",
  // An agent's request that a person has to decide on (step 7.1). Pending ones only.
  "approval",
] as const;

export type RowEntity = (typeof ROW_ENTITIES)[number];

/** The Redis channel for one incident's row events. */
export function incidentChannel(incidentId: string): string {
  return `incident:${incidentId}`;
}

/** Every incident channel, for PSUBSCRIBE. */
export const INCIDENT_CHANNELS = "incident:*";

const rowEventBase = {
  workspaceId: z.uuid(),
  incidentId: z.uuid(),
  entity: z.enum(ROW_ENTITIES),
};

/**
 * The row as JSON (dates as ISO strings). Only what ordering needs is checked; the rest is the
 * row as core read it after the commit.
 */
const wireRowSchema = z.looseObject({
  id: z.uuid(),
  updatedAt: z.iso.datetime({ offset: true }),
});

export const rowEventSchema = z.discriminatedUnion("op", [
  z.object({ ...rowEventBase, op: z.literal("upsert"), row: wireRowSchema }),
  z.object({ ...rowEventBase, op: z.literal("delete"), id: z.uuid() }),
]);

export type RowEvent = z.infer<typeof rowEventSchema>;

/** What realtime sends a page when it may have missed events (Redis reconnected): refetch. */
export const RESYNC = { type: "resync" } as const;

// --- Agent presence (step 4.6) ------------------------------------------------------------------
// Agents hold no WebSocket: each MCP call that names an incident marks the agent active there
// for a minute (in Redis). When an agent appears on an incident, core publishes a hint on the
// incident's channel; apps/realtime reads the incident's current list and sends it to the page,
// and sends it again when someone's minute is up.

/** On an incident's Redis channel: its list of active agents may have changed. */
export const agentsChangedSchema = z.object({
  type: z.literal("agents"),
  workspaceId: z.uuid(),
  incidentId: z.uuid(),
});

export type AgentsChanged = z.infer<typeof agentsChangedSchema>;

/** To a page: the agents active on this incident now (the whole list, replacing the last). */
export const agentsMessageSchema = z.object({
  type: z.literal("agents"),
  agents: z
    .array(z.object({ id: z.uuid(), name: z.string().min(1).max(200) }))
    .max(500),
});

export type AgentsMessage = z.infer<typeof agentsMessageSchema>;

function parseJson(payload: string): unknown {
  try {
    return JSON.parse(payload);
  } catch {
    return undefined;
  }
}

// --- Similar incidents (step 5.5) ---------------------------------------------------------------
// The incident page's suggestions (similar incidents, their fixes) changed: its embedding was
// stored, or a fix was marked used. A hint with no data: each page fetches the suggestions
// with its own session, so what it sees is checked like any read. Realtime passes it on as is.

export const suggestionsChangedSchema = z.object({
  type: z.literal("suggestions"),
  workspaceId: z.uuid(),
  incidentId: z.uuid(),
});

export type SuggestionsChanged = z.infer<typeof suggestionsChangedSchema>;

/** One message on an incident's Redis channel: a row event, an agents or a suggestions hint. */
export function parseChannelMessage(
  payload: string,
): RowEvent | AgentsChanged | SuggestionsChanged | undefined {
  const data = parseJson(payload);
  const parsed = z
    .union([rowEventSchema, agentsChangedSchema, suggestionsChangedSchema])
    .safeParse(data);
  return parsed.success ? parsed.data : undefined;
}

/**
 * One stateless message from the realtime server: a row event, a resync, the agents here, or
 * "the suggestions changed".
 */
export function parseLiveMessage(
  payload: string,
): RowEvent | typeof RESYNC | AgentsMessage | SuggestionsChanged | undefined {
  const data = parseJson(payload);
  if ((data as { type?: unknown } | null)?.type === RESYNC.type) return RESYNC;
  const parsed = z
    .union([rowEventSchema, agentsMessageSchema, suggestionsChangedSchema])
    .safeParse(data);
  return parsed.success ? parsed.data : undefined;
}

/** A row in the browser's cache: at least an id and when it last changed. */
export interface CachedRow {
  id: string;
  updatedAt: string;
}

/**
 * The list after one event. An upsert replaces the row unless the list already holds a newer
 * version (messages from different writers can arrive out of order); a delete removes it and
 * records the id in `deleted`, so a late upsert cannot bring it back. Returns the same array
 * when nothing changed, so the page does not re-render.
 */
export function applyRowEvent<T extends CachedRow>(
  rows: T[],
  event: RowEvent,
  deleted: Set<string>,
  order: (a: T, b: T) => number,
): T[] {
  if (event.op === "delete") {
    deleted.add(event.id);
    const kept = rows.filter((row) => row.id !== event.id);
    return kept.length === rows.length ? rows : kept;
  }
  const row = event.row as unknown as T;
  if (deleted.has(row.id)) return rows;
  const index = rows.findIndex((existing) => existing.id === row.id);
  if (index === -1) return [...rows, row].sort(order);
  const existing = rows[index] as T;
  if (Date.parse(existing.updatedAt) > Date.parse(row.updatedAt)) return rows;
  const next = [...rows];
  next[index] = row;
  return next.sort(order);
}

/** The rows of `cached`, each in its newer version. Adds and removes none. */
export function newestRows<T extends CachedRow>(
  cached: T[],
  rendered: T[],
): T[] {
  if (cached === rendered) return cached;
  const byId = new Map(rendered.map((row) => [row.id, row]));
  let changed = false;
  const rows = cached.map((row) => {
    const other = byId.get(row.id);
    if (!other || Date.parse(other.updatedAt) <= Date.parse(row.updatedAt)) {
      return row;
    }
    changed = true;
    return other;
  });
  return changed ? rows : cached;
}

/** Timeline order: when it happened, then id (as the server sorts it). */
export function byOccurredAt(
  a: { occurredAt: string; id: string },
  b: { occurredAt: string; id: string },
): number {
  return (
    Date.parse(a.occurredAt) - Date.parse(b.occurredAt) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/** Order of recording: when it was saved, then id (as the server sorts it). */
export function byCreatedAt(
  a: { createdAt: string; id: string },
  b: { createdAt: string; id: string },
): number {
  return (
    Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/**
 * A UUID version 7 (RFC 9562): the time in milliseconds, then random bits. Made in the browser
 * for rows written offline (step 4.7); like the server's ids, they sort roughly by creation, so
 * the index stays compact. Needs `crypto.getRandomValues` (browsers, Node, Bun).
 */
export function uuidv7(now: number = Date.now()): string {
  const bytes = new Uint8Array(16);
  // Typed here: this package has neither the DOM's nor Node's types, and both provide it.
  (
    globalThis as unknown as {
      crypto: { getRandomValues(array: Uint8Array): Uint8Array };
    }
  ).crypto.getRandomValues(bytes);
  let time = now;
  for (let i = 5; i >= 0; i--) {
    bytes[i] = time % 256;
    time = Math.floor(time / 256);
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70; // version 7
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80; // RFC 9562 variant
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
