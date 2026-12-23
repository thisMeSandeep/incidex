// Postmortem suggestion queries (CLAUDE.md rule 8). Every function filters by workspace_id.
import { type Executor, postmortemSuggestions } from "@incidex/db";
import type {
  PostmortemField,
  PostmortemSuggestionStatus,
} from "@incidex/shared";
import { and, asc, eq, sql } from "drizzle-orm";
import type { AuthorColumns } from "../actor";
import { authorFields, writerJoins, writerTables } from "../authors";

const author = writerTables("author");
const authorOn = writerJoins(
  author,
  postmortemSuggestions.createdByUserId,
  postmortemSuggestions.createdByAgentId,
);

function selectSuggestions(db: Executor) {
  return db
    .select({
      id: postmortemSuggestions.id,
      incidentId: postmortemSuggestions.incidentId,
      section: postmortemSuggestions.section,
      text: postmortemSuggestions.text,
      status: postmortemSuggestions.status,
      ...authorFields(
        author,
        postmortemSuggestions.createdByUserId,
        postmortemSuggestions.createdByAgentId,
      ),
      createdAt: postmortemSuggestions.createdAt,
      updatedAt: postmortemSuggestions.updatedAt,
    })
    .from(postmortemSuggestions)
    .leftJoin(author.user, authorOn.user)
    .leftJoin(author.agent, authorOn.agent);
}

export async function insertSuggestion(
  db: Executor,
  values: {
    workspaceId: string;
    incidentId: string;
    section: PostmortemField;
    text: string;
  } & AuthorColumns,
) {
  const [row] = await db
    .insert(postmortemSuggestions)
    .values(values)
    .returning({ id: postmortemSuggestions.id });
  if (!row) {
    throw new Error("insert into postmortem_suggestions returned no row");
  }
  return row;
}

export async function findSuggestion(
  db: Executor,
  workspaceId: string,
  suggestionId: string,
) {
  const [row] = await selectSuggestions(db).where(
    and(
      eq(postmortemSuggestions.workspaceId, workspaceId),
      eq(postmortemSuggestions.id, suggestionId),
    ),
  );
  return row;
}

/** The incident's suggestions nobody has decided on, oldest first. */
export function listPendingSuggestions(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  return selectSuggestions(db)
    .where(
      and(
        eq(postmortemSuggestions.workspaceId, workspaceId),
        eq(postmortemSuggestions.incidentId, incidentId),
        eq(postmortemSuggestions.status, "pending"),
      ),
    )
    .orderBy(
      asc(postmortemSuggestions.createdAt),
      asc(postmortemSuggestions.id),
    );
}

/** Decides a pending suggestion. Undefined if it is decided already: only one caller wins. */
export async function decideSuggestion(
  db: Executor,
  workspaceId: string,
  suggestionId: string,
  decision: Exclude<PostmortemSuggestionStatus, "pending">,
  userId: string,
) {
  const [row] = await db
    .update(postmortemSuggestions)
    .set({
      status: decision,
      decidedByUserId: userId,
      decidedAt: sql`now()`,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(postmortemSuggestions.workspaceId, workspaceId),
        eq(postmortemSuggestions.id, suggestionId),
        eq(postmortemSuggestions.status, "pending"),
      ),
    )
    .returning({ id: postmortemSuggestions.id });
  return row;
}

/** How many suggestions this agent made on the incident, decided ones included. */
export function countByAgent(
  db: Executor,
  workspaceId: string,
  incidentId: string,
  agentId: string,
) {
  return db.$count(
    postmortemSuggestions,
    and(
      eq(postmortemSuggestions.workspaceId, workspaceId),
      eq(postmortemSuggestions.incidentId, incidentId),
      eq(postmortemSuggestions.createdByAgentId, agentId),
    ),
  );
}
