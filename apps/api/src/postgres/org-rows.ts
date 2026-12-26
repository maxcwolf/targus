import { and, asc, eq, isNull, ne, or, sql } from 'drizzle-orm';

import type { Installation, NewProject, OrgRecord } from '../ports/project-repository.ts';
import { byteOrder, returned, type PostgresDatabase } from './database.ts';
import { sameName } from './project-rows.ts';
import { orgMemberships, orgs, projects } from './schema.ts';

// The org half of the projects repository, as `src/repositories/org-rows.ts` is for D1.

const orgColumns = {
  orgId: orgs.id,
  githubOrg: orgs.githubOrg,
  installationId: orgs.installationId,
  githubAccountId: orgs.githubAccountId,
};

/** The row with the account id, made now or brought up to date: one statement, so one row. */
async function upsertByAccount(db: PostgresDatabase, project: NewProject): Promise<OrgRecord> {
  const { newOrgId: id, githubOrg, installationId, githubAccountId, createdAt } = project;
  return returned(
    await db
      .insert(orgs)
      .values({ id, githubOrg, installationId, githubAccountId, createdAt })
      .onConflictDoUpdate({ target: orgs.githubAccountId, set: { githubOrg, installationId } })
      .returning(orgColumns),
  );
}

/**
 * The oldest row with the login that is not on another installation, created when there is none.
 * The login is not unique (ADR 0050), so nothing in the table stops two first projects of an org
 * from each making one; the lock on the login, held until the transaction ends, does.
 */
function upsertByLogin(db: PostgresDatabase, project: NewProject): Promise<OrgRecord> {
  const { newOrgId, githubOrg, installationId, createdAt } = project;
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(lower(${githubOrg})))`);
    const sameInstallation =
      installationId === null
        ? undefined
        : or(isNull(orgs.installationId), eq(orgs.installationId, installationId));
    const [existing] = await tx
      .select(orgColumns)
      .from(orgs)
      .where(and(sameName(orgs.githubOrg, githubOrg), sameInstallation))
      .orderBy(asc(orgs.createdAt), byteOrder(orgs.id))
      .limit(1);
    if (existing === undefined) {
      const org = { id: newOrgId, githubOrg, installationId, createdAt };
      return returned(await tx.insert(orgs).values(org).returning(orgColumns));
    }
    if (installationId === null) return existing;
    const updated = await tx
      .update(orgs)
      .set({ installationId })
      .where(eq(orgs.id, existing.orgId))
      .returning(orgColumns);
    return returned(updated);
  });
}

/** The org of a new project (`ProjectRepository.create`). */
export function upsertOrg(db: PostgresDatabase, project: NewProject): Promise<OrgRecord> {
  return project.githubAccountId === null
    ? upsertByLogin(db, project)
    : upsertByAccount(db, project);
}

/** `ProjectRepository.findOrgsFor`. */
export function findOrgsFor(
  db: PostgresDatabase,
  { installationId, account }: Installation,
): Promise<OrgRecord[]> {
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
    .orderBy(asc(orgs.createdAt), byteOrder(orgs.id));
}

/** `ProjectRepository.connectOrg`. The lock keeps two rows from becoming one account at once. */
export function connectOrg(
  db: PostgresDatabase,
  orgId: string,
  { installationId, account }: Installation,
): Promise<string> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${account.id}::bigint)`);
    const [known] = await tx
      .select({ id: orgs.id })
      .from(orgs)
      .where(and(eq(orgs.githubAccountId, account.id), ne(orgs.id, orgId)));
    const left = known?.id ?? orgId;
    await tx
      .delete(orgMemberships)
      .where(or(eq(orgMemberships.orgId, orgId), eq(orgMemberships.orgId, left)));
    if (left !== orgId) {
      await tx.update(projects).set({ orgId: left }).where(eq(projects.orgId, orgId));
      await tx.delete(orgs).where(eq(orgs.id, orgId));
    }
    const rows = await tx
      .update(orgs)
      .set({ githubAccountId: account.id, githubOrg: account.login, installationId })
      .where(eq(orgs.id, left))
      .returning({ id: orgs.id });
    return returned(rows).id;
  });
}
