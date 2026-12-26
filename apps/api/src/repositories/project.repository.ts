import { and, asc, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { projects, projectTokens } from '../db/schema.ts';
import {
  RepoTakenError,
  type NewProject,
  type Project,
  type ProjectRepository,
} from '../ports/project-repository.ts';
import { connectOrg, findOrgsFor, upsertOrg } from './org-rows.ts';
import {
  findProject,
  isLive,
  sameName,
  selectProjects,
  toProject,
  type D1Client,
} from './project-rows.ts';

/** Whether a write broke the unique index on the repository; drizzle wraps D1's own error. */
function isRepoTaken(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.message.includes('projects_repo_lower_unique') || isRepoTaken(error.cause);
}

async function insertProject(db: D1Client, project: NewProject): Promise<Project> {
  const { orgId, ...org } = await upsertOrg(db, project);
  const { id, repo, name, defaultBranch, token, createdAt } = project;
  const row = { id, orgId, repo, name, defaultBranch, createdAt };
  try {
    await db.batch([
      db.insert(projects).values(row),
      db.insert(projectTokens).values({ ...token, projectId: id, createdAt }),
    ]);
  } catch (error) {
    if (isRepoTaken(error)) throw new RepoTakenError(repo, { cause: error });
    throw error;
  }
  return toProject({ ...row, maxDiffPixels: null, prComments: false, ...org });
}

/** D1 adapter for `projects`, joined with `orgs` (ADR 0007: every project hangs off an org). */
export function createProjectRepository(database: D1Database): ProjectRepository {
  const db = drizzle(database);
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
        .orderBy(asc(projects.name), asc(projects.id));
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
