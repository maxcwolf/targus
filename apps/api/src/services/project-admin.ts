import type {
  ConnectInstallationRequest,
  CreateInstallationProjectRequest,
  CreateProjectRequest,
  CreateProjectResponse,
  CreateProjectTokenRequest,
  CreateProjectTokenResponse,
  CurrentProjectResponse,
  DeleteProjectRequest,
  GetProjectResponse,
  ListInstallationReposQuery,
  ListInstallationReposResponse,
  ListInstallationsResponse,
  ListProjectsResponse,
  ListProjectTokensResponse,
  UpdateProjectRequest,
} from '@targus/core';

import { connectInstallation, createProject } from './admin-project.service.ts';
import type { ServiceDeps } from './deps.ts';
import {
  createInstallationProject,
  listInstallationRepos,
  listInstallations,
} from './installation.service.ts';
import type { Reviewer } from './principal.ts';
import { listProjects } from './project.service.ts';
import { deleteProject, getProject, updateProject } from './project-settings.service.ts';
import {
  createProjectToken,
  listProjectTokens,
  resetProjectTokens,
  revokeProjectToken,
} from './project-token.service.ts';

/** The use-cases about projects themselves: finding, making, changing and deleting them. */
export interface ProjectAdminServices {
  createProject(request: CreateProjectRequest): Promise<CreateProjectResponse>;
  connectInstallation(request: ConnectInstallationRequest): Promise<CurrentProjectResponse>;
  resetProjectTokens(repo: string): Promise<CreateProjectTokenResponse>;
  getProject(reviewer: Reviewer, projectId: string): Promise<GetProjectResponse>;
  updateProject(
    reviewer: Reviewer,
    projectId: string,
    changes: UpdateProjectRequest,
  ): Promise<GetProjectResponse>;
  deleteProject(
    reviewer: Reviewer,
    projectId: string,
    request: DeleteProjectRequest,
  ): Promise<void>;
  listProjectTokens(reviewer: Reviewer, projectId: string): Promise<ListProjectTokensResponse>;
  createProjectToken(
    reviewer: Reviewer,
    projectId: string,
    request: CreateProjectTokenRequest,
  ): Promise<CreateProjectTokenResponse>;
  revokeProjectToken(reviewer: Reviewer, projectId: string, tokenId: string): Promise<void>;
  listProjects(reviewer: Reviewer): Promise<ListProjectsResponse>;
  listInstallations(reviewer: Reviewer): Promise<ListInstallationsResponse>;
  listInstallationRepos(
    reviewer: Reviewer,
    installationId: number,
    query?: ListInstallationReposQuery,
  ): Promise<ListInstallationReposResponse>;
  createInstallationProject(
    reviewer: Reviewer,
    installationId: number,
    request: CreateInstallationProjectRequest,
  ): Promise<CreateProjectResponse>;
}

export function bindProjectAdmin(deps: ServiceDeps): ProjectAdminServices {
  return {
    createProject: (request) => createProject(deps, request),
    connectInstallation: (request) => connectInstallation(deps, request),
    resetProjectTokens: (repo) => resetProjectTokens(deps, repo),
    getProject: (reviewer, projectId) => getProject(deps, reviewer, projectId),
    updateProject: (reviewer, projectId, changes) =>
      updateProject(deps, reviewer, projectId, changes),
    deleteProject: (reviewer, projectId, request) =>
      deleteProject(deps, reviewer, projectId, request),
    listProjectTokens: (reviewer, projectId) => listProjectTokens(deps, reviewer, projectId),
    createProjectToken: (reviewer, projectId, request) =>
      createProjectToken(deps, reviewer, projectId, request),
    revokeProjectToken: (reviewer, projectId, tokenId) =>
      revokeProjectToken(deps, reviewer, projectId, tokenId),
    listProjects: (reviewer) => listProjects(deps, reviewer),
    listInstallations: (reviewer) => listInstallations(deps, reviewer),
    listInstallationRepos: (reviewer, installationId, query) =>
      listInstallationRepos(deps, reviewer, installationId, query),
    createInstallationProject: (reviewer, installationId, request) =>
      createInstallationProject(deps, reviewer, installationId, request),
  };
}
