import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';

import type { Project, ProjectOrg } from '../ports/project-repository.ts';
import type { PostgresDatabase } from './database.ts';
import { orgs, projects } from './schema.ts';

// How a project is read with its org: shared by the repositories that answer projects.

type ProjectRow = Omit<Project, 'org'> & ProjectOrg;

export function toProject(row: ProjectRow): Project {
  const { githubOrg, installationId, githubAccountId, ...project } = row;
  return { ...project, org: { githubOrg, installationId, githubAccountId } };
}

export const projectColumns = {
  id: projects.id,
  orgId: projects.orgId,
  repo: projects.repo,
  name: projects.name,
  defaultBranch: projects.defaultBranch,
  maxDiffPixels: projects.maxDiffPixels,
  prComments: projects.prComments,
  createdAt: projects.createdAt,
  githubOrg: orgs.githubOrg,
  installationId: orgs.installationId,
  githubAccountId: orgs.githubAccountId,
};

export function selectProjects(db: PostgresDatabase) {
  return db.select(projectColumns).from(projects).innerJoin(orgs, eq(orgs.id, projects.orgId));
}

export const isLive = isNull(projects.deletedAt);

export async function findProject(db: PostgresDatabase, where: SQL): Promise<Project | null> {
  const [row] = await selectProjects(db).where(and(where, isLive));
  return row === undefined ? null : toProject(row);
}

/** `column` holds `name`, ignoring case, as GitHub does for logins and repository names. */
export function sameName(column: typeof orgs.githubOrg | typeof projects.repo, name: string): SQL {
  return sql`lower(${column}) = lower(${name})`;
}
