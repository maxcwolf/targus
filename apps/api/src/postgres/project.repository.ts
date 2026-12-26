import { and, eq } from 'drizzle-orm';

import {
  RepoTakenError,
  type NewProject,
  type Project,
  type ProjectRepository,
} from '../ports/project-repository.ts';
import { byteOrder, type PostgresDatabase } from './database.ts';
import { connectOrg, findOrgsFor, upsertOrg } from './org-rows.ts';
import { findProject, isLive, sameName, selectProjects, toProject } from './project-rows.ts';
import { projects, projectTokens } from './schema.ts';

/** Whether a write broke the unique index on the repository; drizzle wraps the driver's error. */
function isRepoTaken(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if ('constraint' in error && error.constraint === 'projects_repo_lower_unique') return true;
  return isRepoTaken(error.cause);
}

async function insertProject(db: PostgresDatabase, project: NewProject): Promise<Project> {
  const { orgId, ...org } = await upsertOrg(db, project);
  const { id, repo, name, defaultBranch, token, createdAt } = project;
  const row = { id, orgId, repo, name, defaultBranch, createdAt };
  try {
    await db.transaction(async (tx) => {
      await tx.insert(projects).values(row);
      await tx.insert(projectTokens).values({ ...token, projectId: id, createdAt });
    });
  } catch (error) {
    if (isRepoTaken(error)) throw new RepoTakenError(repo, { cause: error });
    throw error;
  }
  return toProject({ ...row, maxDiffPixels: null, prComments: false, ...org });
}

/** Postgres adapter for `projects`, joined with `orgs` (ADR 0007). */
export function createPostgresProjectRepository(db: PostgresDatabase): ProjectRepository {
  const findById = (id: string) => findProject(db, eq(projects.id, id));

  return {
    create: (project) => insertProject(db, project),
    findOrgsFor: (installation) => findOrgsFor(db, installation),
    connectOrg: (orgId, installation) => connectOrg(db, orgId, installation),
    findById,
    findByRepo: (repo) => findProject(db, sameName(projects.repo, repo)),
    async listAll() {
      const rows = await selectProjects(db)
        .where(isLive)
        .orderBy(byteOrder(projects.name), byteOrder(projects.id));
      return rows.map(toProject);
    },
    async update(id, changes) {
      await db
        .update(projects)
        .set(changes)
        .where(and(eq(projects.id, id), isLive));
      return findById(id);
    },
    async markDeleted(id, at) {
      await db
        .update(projects)
        .set({ deletedAt: at })
        .where(and(eq(projects.id, id), isLive));
    },
  };
}
