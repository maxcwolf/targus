import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';

import { orgMemberships, orgs, projects } from '../db/schema.ts';
import type { Installation, NewProject, OrgRecord } from '../ports/project-repository.ts';
import { sameName, type D1Client } from './project-rows.ts';

// The org half of the projects repository. An org is one GitHub account, by its account id; the
// login is only the name it had when it was last read (ADR 0053).

const orgColumns = {
  orgId: orgs.id,
  githubOrg: orgs.githubOrg,
  installationId: orgs.installationId,
  githubAccountId: orgs.githubAccountId,
};

/** The row with the account id, made now or brought up to date: one statement, so one row. */
function upsertByAccount(db: D1Client, project: NewProject): Promise<OrgRecord> {
  const { newOrgId: id, githubOrg, installationId, githubAccountId, createdAt } = project;
  return db
    .insert(orgs)
    .values({ id, githubOrg, installationId, githubAccountId, createdAt })
    .onConflictDoUpdate({ target: orgs.githubAccountId, set: { githubOrg, installationId } })
    .returning(orgColumns)
    .get();
}

/**
 * The oldest row with the login that is not on another installation, created when there is none.
 * The login is not unique (ADR 0050), so no `ON CONFLICT` can name it. One D1 batch, which is one
 * transaction, inserts the row unless there is one and then fills in its installation, so two first
 * projects of an org made at once share it.
 */
async function upsertByLogin(db: D1Client, project: NewProject): Promise<OrgRecord> {
  const { newOrgId, githubOrg, installationId } = project;
  const createdAt = sql.param(project.createdAt, orgs.createdAt);
  const isMatch = sql`${sameName(orgs.githubOrg, githubOrg)} AND coalesce(${orgs.installationId}, ${installationId}, 0) = coalesce(${installationId}, ${orgs.installationId}, 0)`;
  const [, rows] = await db.batch([
    db
      .insert(orgs)
      .select(
        sql`SELECT ${newOrgId}, ${githubOrg}, ${installationId}, NULL, ${createdAt} WHERE NOT EXISTS (SELECT 1 FROM ${orgs} WHERE ${isMatch})`,
      ),
    db
      .update(orgs)
      .set({ installationId: sql`coalesce(${installationId}, ${orgs.installationId})` })
      .where(
        sql`${orgs.id} = (SELECT ${orgs.id} FROM ${orgs} WHERE ${isMatch} ORDER BY ${orgs.createdAt}, ${orgs.id} LIMIT 1)`,
      )
      .returning(orgColumns),
  ]);
  const [org] = rows;
  if (org === undefined) throw new Error('the org was neither found nor created');
  return org;
}

/** The org of a new project (`ProjectRepository.create`). */
export function upsertOrg(db: D1Client, project: NewProject): Promise<OrgRecord> {
  return project.githubAccountId === null
    ? upsertByLogin(db, project)
    : upsertByAccount(db, project);
}

/** `ProjectRepository.findOrgsFor`. */
export function findOrgsFor(db: D1Client, installation: Installation): Promise<OrgRecord[]> {
  const { installationId, account } = installation;
  return db
    .select(orgColumns)
    .from(orgs)
    .where(
      or(
        eq(orgs.githubAccountId, account.id),
        and(
          isNull(orgs.githubAccountId),
          or(eq(orgs.installationId, installationId), sameName(orgs.githubOrg, account.login)),
        ),
      ),
    )
    .orderBy(asc(orgs.createdAt), asc(orgs.id));
}

/** `ProjectRepository.connectOrg`, as one D1 batch, which is one transaction. */
export async function connectOrg(
  db: D1Client,
  orgId: string,
  { installationId, account }: Installation,
): Promise<string> {
  const other = sql`(SELECT known.id FROM ${orgs} AS known WHERE known.github_account_id = ${account.id} AND known.id <> ${orgId})`;
  const [, , , rows] = await db.batch([
    db
      .update(projects)
      .set({ orgId: other })
      .where(and(eq(projects.orgId, orgId), sql`EXISTS ${other}`)),
    db
      .delete(orgMemberships)
      .where(or(eq(orgMemberships.orgId, orgId), sql`${orgMemberships.orgId} IN ${other}`)),
    db.delete(orgs).where(and(eq(orgs.id, orgId), sql`EXISTS ${other}`)),
    db
      .update(orgs)
      .set({ githubAccountId: account.id, githubOrg: account.login, installationId })
      .where(or(eq(orgs.id, orgId), eq(orgs.githubAccountId, account.id)))
      .returning({ id: orgs.id }),
  ]);
  const [org] = rows;
  if (org === undefined) throw new Error(`there is no org ${orgId}`);
  return org.id;
}
