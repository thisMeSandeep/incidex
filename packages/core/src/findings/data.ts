// Finding queries (CLAUDE.md rule 8): SQL only, no actor, no permission checks. Every
// function filters by workspace_id.
import { type Executor, findings } from "@incidex/db";
import type { FindingConfidence, FindingKind } from "@incidex/shared";
import { and, asc, eq, sql } from "drizzle-orm";
import type { AuthorColumns, EditorColumns } from "../actor";
import {
  authorFields,
  editorFields,
  writerJoins,
  writerTables,
} from "../authors";

const author = writerTables("author");
const editor = writerTables("editor");
const authorOn = writerJoins(
  author,
  findings.createdByUserId,
  findings.createdByAgentId,
);
const editorOn = writerJoins(
  editor,
  findings.updatedByUserId,
  findings.updatedByAgentId,
);

/** Findings with their author's and last editor's names (four LEFT joins, see authors.ts). */
function selectFindings(db: Executor) {
  return db
    .select({
      id: findings.id,
      incidentId: findings.incidentId,
      kind: findings.kind,
      statement: findings.statement,
      confidence: findings.confidence,
      evidence: findings.evidence,
      ...authorFields(
        author,
        findings.createdByUserId,
        findings.createdByAgentId,
      ),
      ...editorFields(
        editor,
        findings.updatedByUserId,
        findings.updatedByAgentId,
      ),
      createdAt: findings.createdAt,
      updatedAt: findings.updatedAt,
    })
    .from(findings)
    .leftJoin(author.user, authorOn.user)
    .leftJoin(author.agent, authorOn.agent)
    .leftJoin(editor.user, editorOn.user)
    .leftJoin(editor.agent, editorOn.agent);
}

export async function insertFinding(
  db: Executor,
  values: {
    workspaceId: string;
    incidentId: string;
    kind: FindingKind;
    statement: string;
    confidence: FindingConfidence;
    evidence: string;
  } & AuthorColumns,
) {
  const [row] = await db
    .insert(findings)
    .values(values)
    .returning({ id: findings.id });
  if (!row) throw new Error("insert into findings returned no row");
  return row;
}

export async function findFinding(
  db: Executor,
  workspaceId: string,
  findingId: string,
) {
  const [row] = await selectFindings(db).where(
    and(eq(findings.workspaceId, workspaceId), eq(findings.id, findingId)),
  );
  return row;
}

/** Who wrote the finding, for the agent edit rule. Undefined if it does not exist. */
export async function findFindingAuthor(
  db: Executor,
  workspaceId: string,
  findingId: string,
) {
  const [row] = await db
    .select({ createdByAgentId: findings.createdByAgentId })
    .from(findings)
    .where(
      and(eq(findings.workspaceId, workspaceId), eq(findings.id, findingId)),
    );
  return row;
}

/** One incident's findings in the order they were recorded (index: workspace, incident, created_at). */
export function listFindings(
  db: Executor,
  workspaceId: string,
  incidentId: string,
) {
  return (
    selectFindings(db)
      .where(
        and(
          eq(findings.workspaceId, workspaceId),
          eq(findings.incidentId, incidentId),
        ),
      )
      // id breaks ties between findings recorded in the same instant.
      .orderBy(asc(findings.createdAt), asc(findings.id))
  );
}

/** Changes only the fields given and records the editor. Returns the id, or undefined. */
export async function updateFinding(
  db: Executor,
  workspaceId: string,
  findingId: string,
  changes: {
    kind?: FindingKind;
    statement?: string;
    confidence?: FindingConfidence;
    evidence?: string;
  } & EditorColumns,
) {
  const [row] = await db
    .update(findings)
    .set({ ...changes, updatedAt: sql`now()` })
    .where(
      and(eq(findings.workspaceId, workspaceId), eq(findings.id, findingId)),
    )
    .returning({ id: findings.id });
  return row?.id;
}

export async function deleteFinding(
  db: Executor,
  workspaceId: string,
  findingId: string,
) {
  const [row] = await db
    .delete(findings)
    .where(
      and(eq(findings.workspaceId, workspaceId), eq(findings.id, findingId)),
    )
    .returning({ id: findings.id, incidentId: findings.incidentId });
  // The incident too: the delete is announced on its channel (step 4.5).
  return row;
}

/** How many of the incident's findings this agent wrote. */
export function countByAgent(
  db: Executor,
  workspaceId: string,
  incidentId: string,
  agentId: string,
) {
  return db.$count(
    findings,
    and(
      eq(findings.workspaceId, workspaceId),
      eq(findings.incidentId, incidentId),
      eq(findings.createdByAgentId, agentId),
    ),
  );
}
