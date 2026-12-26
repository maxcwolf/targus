import {
  TargusError,
  type DeleteProjectRequest,
  type GetProjectResponse,
  type UpdateProjectRequest,
} from '@targus/core';

import type { Project } from '../ports/project-repository.ts';
import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';
import { readOnlyReason, requireProject, requireProjectWrite } from './project-access.service.ts';
import { summaryOf } from './project.service.ts';

type SettingsDeps = Pick<
  ServiceDeps,
  'clock' | 'config' | 'github' | 'log' | 'memberships' | 'projects'
>;

function toResponse(
  { config }: Pick<ServiceDeps, 'config'>,
  project: Project,
  readOnly: string | null,
): GetProjectResponse {
  const { maxDiffPixels, prComments, createdAt } = project;
  return {
    project: {
      ...summaryOf(project),
      maxDiffPixels,
      prComments,
      createdAt: createdAt.toISOString(),
    },
    defaultMaxDiffPixels: config.maxDiffPixels,
    readOnlyReason: readOnly,
  };
}

/** `GET /api/projects/:id`: the project, its settings, and whether the reviewer may change them. */
export async function getProject(
  deps: SettingsDeps,
  reviewer: Reviewer,
  projectId: string,
): Promise<GetProjectResponse> {
  const project = await requireProject(deps, reviewer, projectId);
  return toResponse(deps, project, await readOnlyReason(deps, reviewer, project));
}

/** `PATCH /api/projects/:id`: change the settings the request names, and answer them all. */
export async function updateProject(
  deps: SettingsDeps,
  reviewer: Reviewer,
  projectId: string,
  changes: UpdateProjectRequest,
): Promise<GetProjectResponse> {
  const { id } = await requireProjectWrite(deps, reviewer, projectId);
  const updated = await deps.projects.update(id, changes);
  if (updated === null) throw new TargusError('not_found', `no project ${projectId}`);
  return toResponse(deps, updated, null);
}

/**
 * `DELETE /api/projects/:id`: the project is gone from targus at once, its tokens with it, and its
 * repository can have a new one. The rows and images stay until they are purged. The request
 * repeats the repository's name, so one wrong click deletes nothing.
 */
export async function deleteProject(
  deps: SettingsDeps,
  reviewer: Reviewer,
  projectId: string,
  { repo }: DeleteProjectRequest,
): Promise<void> {
  const project = await requireProjectWrite(deps, reviewer, projectId);
  if (repo !== project.repo) {
    throw new TargusError('bad_request', `type ${project.repo} to delete its project`);
  }
  await deps.projects.markDeleted(project.id, deps.clock.now());
}
