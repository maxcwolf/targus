import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';

import type {
  NewProject,
  Project,
  ProjectOrg,
  ProjectRepository,
} from '../ports/project-repository.ts';
import { byteOrder, returned, type PostgresDatabase } from './database.ts';
import { orgs, projects, projectTokens } from './schema.ts';

type Row = Pick<
  typeof projects.$inferSelect,
  'id' | 'orgId' | 'repo' | 'name' | 'defaultBranch' | 'createdAt'
> &
  ProjectOrg;

function toProject(row: Row): Project {
  const { githubOrg, installationId, githubAccountId, ...project } = row;
  return { ...project, org: { githubOrg, installationId, githubAccountId } };
}

function selectProjects(db: PostgresDatabase) {
  return db
    .select({
      id: projects.id,
      orgId: projects.orgId,
      repo: projects.repo,
      name: projects.name,
      defaultBranch: projects.defaultBranch,
      createdAt: projects.createdAt,
      githubOrg: orgs.githubOrg,
      installationId: orgs.installationId,
      githubAccountId: orgs.githubAccountId,
    })
    .from(projects)
    .innerJoin(orgs, eq(orgs.id, projects.orgId));
}

const isLive = isNull(projects.deletedAt);

async function findOne(db: PostgresDatabase, where: SQL): Promise<Project | null> {
  const [row] = await selectProjects(db).where(and(where, isLive));
  return row === undefined ? null : toProject(row);
}

/** The project of a live token, read from `project_tokens_token_hash_unique`. */
async function findByTokenHash(db: PostgresDatabase, tokenHash: string): Promise<Project | null> {
  const [row] = await selectProjects(db)
    .innerJoin(projectTokens, eq(projectTokens.projectId, projects.id))
    .where(and(eq(projectTokens.tokenHash, tokenHash), isNull(projectTokens.revokedAt), isLive));
  return row === undefined ? null : toProject(row);
}

/** `column` holds `name`, ignoring case, as GitHub does for logins and repository names. */
function sameName(column: typeof orgs.githubOrg | typeof projects.repo, name: string): SQL {
  return sql`lower(${column}) = lower(${name})`;
}

/** The account id stays only while the installation it was read from does. */
function keepAccountIdIfSame(installationId: number): SQL {
  return sql`CASE WHEN ${orgs.installationId} = ${installationId} THEN ${orgs.githubAccountId} ELSE NULL END`;
}

/** What `upsertOrg` answers: the org's id and the fields every project of it carries. */
type StoredOrg = ProjectOrg & { readonly orgId: string };

const storedOrg = {
  orgId: orgs.id,
  githubOrg: orgs.githubOrg,
  installationId: orgs.installationId,
  githubAccountId: orgs.githubAccountId,
};

/**
 * The org with the login `project.githubOrg`, created when there is none. The login is not unique
 * (ADR 0050), so nothing in the table stops two first projects of an org from each making one; the
 * lock on the login, held until the transaction ends, does.
 */
function upsertOrg(db: PostgresDatabase, project: NewProject): Promise<StoredOrg> {
  const { newOrgId, githubOrg, installationId, createdAt } = project;
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(lower(${githubOrg})))`);
    const [existing] = await tx
      .select(storedOrg)
      .from(orgs)
      .where(sameName(orgs.githubOrg, githubOrg))
      .orderBy(asc(orgs.createdAt), byteOrder(orgs.id))
      .limit(1);
    if (existing === undefined) {
      const org = { id: newOrgId, githubOrg, installationId, createdAt };
      return returned(await tx.insert(orgs).values(org).returning(storedOrg));
    }
    if (installationId === null) return existing;
    const updated = await tx
      .update(orgs)
      .set({ installationId, githubAccountId: keepAccountIdIfSame(installationId) })
      .where(eq(orgs.id, existing.orgId))
      .returning(storedOrg);
    return returned(updated);
  });
}

/** Postgres adapter for `projects`, joined with `orgs` (ADR 0007). */
export function createPostgresProjectRepository(db: PostgresDatabase): ProjectRepository {
  return {
    async create(project) {
      const { orgId, ...org } = await upsertOrg(db, project);
      const { id, repo, name, defaultBranch, token, createdAt } = project;
      const row = { id, orgId, repo, name, defaultBranch, createdAt };
      await db.transaction(async (tx) => {
        await tx.insert(projects).values(row);
        await tx.insert(projectTokens).values({ ...token, projectId: id, createdAt });
      });
      return toProject({ ...row, ...org });
    },
    async setOrgAccountId(orgId, installationId, githubAccountId) {
      await db
        .update(orgs)
        .set({ githubAccountId })
        .where(
          and(
            eq(orgs.id, orgId),
            eq(orgs.installationId, installationId),
            sql`NOT EXISTS (SELECT 1 FROM ${orgs} AS other WHERE other.github_account_id = ${githubAccountId})`,
          ),
        );
    },
    findById: (id) => findOne(db, eq(projects.id, id)),
    findByRepo: (repo) => findOne(db, sameName(projects.repo, repo)),
    findByTokenHash: (tokenHash) => findByTokenHash(db, tokenHash),
    async listAll() {
      const rows = await selectProjects(db)
        .where(isLive)
        .orderBy(byteOrder(projects.name), byteOrder(projects.id));
      return rows.map(toProject);
    },
  };
}
