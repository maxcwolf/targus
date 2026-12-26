import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { orgs, projects, projectTokens } from '../db/schema.ts';
import type {
  NewProject,
  Project,
  ProjectOrg,
  ProjectRepository,
} from '../ports/project-repository.ts';

type Row = Pick<
  typeof projects.$inferSelect,
  'id' | 'orgId' | 'repo' | 'name' | 'defaultBranch' | 'createdAt'
> &
  ProjectOrg;

function toProject(row: Row): Project {
  const { githubOrg, installationId, githubAccountId, ...project } = row;
  return { ...project, org: { githubOrg, installationId, githubAccountId } };
}

type Db = ReturnType<typeof drizzle>;

function selectProjects(db: Db) {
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

async function findOne(db: Db, where: SQL): Promise<Project | null> {
  const row = await selectProjects(db).where(and(where, isLive)).get();
  return row === undefined ? null : toProject(row);
}

/** The project of a live token, read from `project_tokens_token_hash_unique`. */
async function findByTokenHash(db: Db, tokenHash: string): Promise<Project | null> {
  const row = await selectProjects(db)
    .innerJoin(projectTokens, eq(projectTokens.projectId, projects.id))
    .where(and(eq(projectTokens.tokenHash, tokenHash), isNull(projectTokens.revokedAt), isLive))
    .get();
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
 * (ADR 0050), so no `ON CONFLICT` can name it. One D1 batch, which is one transaction, inserts the
 * row unless the login has one and then updates the login's oldest row, so two first projects of an
 * org made at once share it.
 */
async function upsertOrg(db: Db, project: NewProject): Promise<StoredOrg> {
  const { githubOrg, installationId } = project;
  const createdAt = sql.param(project.createdAt, orgs.createdAt);
  const hasLogin = sameName(orgs.githubOrg, githubOrg);
  const [, rows] = await db.batch([
    db
      .insert(orgs)
      .select(
        sql`SELECT ${project.newOrgId}, ${githubOrg}, ${installationId}, NULL, ${createdAt} WHERE NOT EXISTS (SELECT 1 FROM ${orgs} WHERE ${hasLogin})`,
      ),
    db
      .update(orgs)
      .set(
        // With no installation id, a no-op, so that `returning` still yields the row.
        installationId === null
          ? { installationId: sql`${orgs.installationId}` }
          : { installationId, githubAccountId: keepAccountIdIfSame(installationId) },
      )
      .where(
        sql`${orgs.id} = (SELECT ${orgs.id} FROM ${orgs} WHERE ${hasLogin} ORDER BY ${orgs.createdAt}, ${orgs.id} LIMIT 1)`,
      )
      .returning(storedOrg),
  ]);
  const [org] = rows;
  if (org === undefined) throw new Error('the org was neither found nor created');
  return org;
}

/** D1 adapter for `projects`, joined with `orgs` (ADR 0007: every project hangs off an org). */
export function createProjectRepository(database: D1Database): ProjectRepository {
  const db = drizzle(database);

  return {
    async create(project) {
      const { orgId, ...org } = await upsertOrg(db, project);
      const { id, repo, name, defaultBranch, token, createdAt } = project;
      const row = { id, orgId, repo, name, defaultBranch, createdAt };
      await db.batch([
        db.insert(projects).values(row),
        db.insert(projectTokens).values({ ...token, projectId: id, createdAt }),
      ]);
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
        .orderBy(asc(projects.name), asc(projects.id));
      return rows.map(toProject);
    },
  };
}
