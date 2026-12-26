import {
  TargusError,
  type ConnectInstallationRequest,
  type CreateProjectRequest,
  type CreateProjectResponse,
  type CurrentProjectResponse,
} from '@targus/core';

import type { Installation } from '../ports/project-repository.ts';
import type { ServiceDeps } from './deps.ts';
import { claimOrg } from './org.service.ts';
import { currentProject, insertProject } from './project.service.ts';

type AdminDeps = Pick<
  ServiceDeps,
  'clock' | 'config' | 'github' | 'ids' | 'log' | 'projects' | 'tokens'
>;

/**
 * The installation an operator names, with its account. The login they give must be the account's:
 * the id alone is a number that is easily mistyped, and a wrong one would show the project to
 * another account.
 */
async function readInstallation(
  deps: AdminDeps,
  githubOrg: string,
  installationId: number,
): Promise<Installation> {
  const account = await deps.github.installationAccount(installationId);
  if (account === null) {
    throw new TargusError('bad_request', `the GitHub App has no installation ${installationId}`);
  }
  if (account.login.toLowerCase() !== githubOrg.toLowerCase()) {
    throw new TargusError(
      'bad_request',
      `installation ${installationId} is on ${account.login}, not on ${githubOrg}`,
    );
  }
  return { installationId, account };
}

/**
 * `POST /api/admin/projects`: create a project and its org. With an installation the org is the
 * account GitHub says it is on, and an org an admin made earlier under that login, without an
 * installation, becomes it. Without one, or on a server with no GitHub App to ask, the org is known
 * by its login only, and nobody can open its projects until it is connected.
 */
export async function createProject(
  deps: AdminDeps,
  request: CreateProjectRequest,
): Promise<CreateProjectResponse> {
  const { installationId, githubOrg } = request;
  const unknownAccount = { ...request, githubAccountId: null, createdBy: null };
  if (installationId === null || deps.config.githubApp === null) {
    return insertProject(deps, unknownAccount);
  }
  const installation = await readInstallation(deps, githubOrg, installationId);
  await claimOrg(deps, installation, { byLogin: true });
  const { id: githubAccountId, login } = installation.account;
  return insertProject(deps, { ...unknownAccount, githubOrg: login, githubAccountId });
}

/**
 * `POST /api/admin/projects/installation`: record the App installation the account behind a project
 * has now, for a project created before the App was installed, or after it was reinstalled.
 * `conflict` when the project is known to belong to another account.
 */
export async function connectInstallation(
  deps: AdminDeps,
  { repo, githubOrg, installationId }: ConnectInstallationRequest,
): Promise<CurrentProjectResponse> {
  const project = await deps.projects.findByRepo(repo);
  if (project === null) throw new TargusError('not_found', `no project for ${repo}`);
  const installation = await readInstallation(deps, githubOrg, installationId);
  const { githubAccountId } = project.org;
  if (githubAccountId !== null && githubAccountId !== installation.account.id) {
    throw new TargusError(
      'conflict',
      `${repo} belongs to another GitHub account than ${githubOrg}`,
    );
  }
  await deps.projects.connectOrg(project.orgId, installation);
  const connected = await deps.projects.findById(project.id);
  return currentProject(connected ?? project);
}
