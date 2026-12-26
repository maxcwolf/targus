import {
  TargusError,
  type CreateProjectRequest,
  type CreateProjectResponse,
  type CurrentProjectResponse,
  type ListProjectsResponse,
  type ProjectSummary,
} from '@targus/core';

import { RepoTakenError, type Project } from '../ports/project-repository.ts';
import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';
import { issueToken } from './project-token.service.ts';
import { visibleOrgs } from './visible-orgs.ts';

/** What the token a project is created with is called, in the migration of older projects too. */
const firstTokenName = 'Default';

/** A project to insert: the request, and what the caller found out about it. */
export interface ProjectToInsert extends CreateProjectRequest {
  /** The id of the account the installation is on; null when there is none to ask. */
  readonly githubAccountId: number | null;
  /** The id of the reviewer who creates it; null for an admin. */
  readonly createdBy: string | null;
}

/**
 * Insert a project (and its org when new) and return its token. The token is shown exactly once;
 * only its hash is stored (plan.md section 12). `conflict` when the repository has a project, also
 * when someone else creates one for it at the same moment.
 */
export async function insertProject(
  deps: Pick<ServiceDeps, 'clock' | 'ids' | 'tokens' | 'projects'>,
  { createdBy, ...request }: ProjectToInsert,
): Promise<CreateProjectResponse> {
  const conflict = () =>
    new TargusError('conflict', `a project for ${request.repo} already exists`);
  if ((await deps.projects.findByRepo(request.repo)) !== null) throw conflict();
  const id = deps.ids.next();
  const newOrgId = deps.ids.next();
  const { token, record } = await issueToken(deps, firstTokenName, createdBy);
  const createdAt = deps.clock.now();
  try {
    const { orgId, repo, name, defaultBranch } = await deps.projects.create({
      ...request,
      id,
      newOrgId,
      token: record,
      createdAt,
    });
    return { project: { id, orgId, repo, name, defaultBranch }, token };
  } catch (error) {
    throw error instanceof RepoTakenError ? conflict() : error;
  }
}

/** A project as the API answers it: never the token hash. */
export function summaryOf(project: Project): ProjectSummary {
  return {
    id: project.id,
    orgId: project.orgId,
    githubOrg: project.org.githubOrg,
    repo: project.repo,
    name: project.name,
    defaultBranch: project.defaultBranch,
  };
}

/**
 * `GET /api/projects/current`: the project its token authenticated. Nothing to check beyond the
 * token, so `targus run` can ask before it spends minutes capturing.
 */
export function currentProject(project: Project): CurrentProjectResponse {
  return { project: summaryOf(project) };
}

/**
 * `GET /api/projects`: the projects whose org the reviewer belongs to (`visibleOrgs`).
 */
export async function listProjects(
  deps: Pick<ServiceDeps, 'clock' | 'github' | 'log' | 'memberships' | 'projects'>,
  reviewer: Reviewer,
): Promise<ListProjectsResponse> {
  const projects = await deps.projects.listAll();
  const { ids, incomplete } = await visibleOrgs(deps, reviewer, projects);
  return { projects: projects.filter(({ orgId }) => ids.has(orgId)).map(summaryOf), incomplete };
}
