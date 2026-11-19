import { type Executor, members, workspaces } from "@incidex/db";
import type { MemberRole } from "@incidex/shared";
import { eq } from "drizzle-orm";

export async function insertWorkspace(
  db: Executor,
  values: { name: string; slug: string; description: string },
) {
  const [row] = await db.insert(workspaces).values(values).returning();
  if (!row) throw new Error("insert into workspaces returned no row");
  return row;
}

/** User-level lookup: slugs are global, and membership is checked by the caller. */
export async function findWorkspaceBySlug(db: Executor, slug: string) {
  const [row] = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.slug, slug));
  return row;
}

/** User-level lookup: the workspaces a user belongs to, with their role in each. */
export async function listWorkspacesOfUser(db: Executor, userId: string) {
  return db
    .select({
      id: workspaces.id,
      slug: workspaces.slug,
      name: workspaces.name,
      role: members.role,
    })
    .from(members)
    .innerJoin(workspaces, eq(workspaces.id, members.workspaceId))
    .where(eq(members.userId, userId))
    .orderBy(workspaces.name)
    .then((rows) => rows.map((r) => ({ ...r, role: r.role as MemberRole })));
}
