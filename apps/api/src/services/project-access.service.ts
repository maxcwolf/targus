import { isTargusError, TargusError } from '@targus/core';

import type { Project } from '../ports/project-repository.ts';
import { requireProjectAccess } from './access.service.ts';
import type { ServiceDeps } from './deps.ts';
import { answerFromGitHub, GitHubSilentError } from './github-answer.ts';
import type { Reviewer } from './principal.ts';

type ProjectAccessDeps = Pick<ServiceDeps, 'clock' | 'github' | 'log' | 'memberships' | 'projects'>;

/** A project the reviewer may read: `not_found` when there is none, `forbidden` outside its org. */
export async function requireProject(
  deps: ProjectAccessDeps,
  reviewer: Reviewer,
  projectId: string,
): Promise<Project> {
  const project = await deps.projects.findById(projectId);
  if (project === null) throw new TargusError('not_found', `no project ${projectId}`);
  await requireProjectAccess(deps, { kind: 'reviewer', reviewer }, project);
  return project;
}

/**
 * Whether the reviewer can push to a repository under the installation. The owner of a personal
 * account can push to all of its repositories.
 */
export async function canWriteRepo(
  deps: Pick<ServiceDeps, 'github' | 'log'>,
  { user }: Reviewer,
  installation: { readonly installationId: number; readonly githubAccountId: number | null },
  repo: string,
): Promise<boolean> {
  const { installationId, githubAccountId } = installation;
  if (githubAccountId === user.githubId) return true;
  const [permission] = await answerFromGitHub(deps, installationId, () =>
    deps.github.repoPermissions(installationId, { id: user.githubId, login: user.login }, [repo]),
  );
  return permission === 'write' || permission === 'admin';
}

/** `forbidden` when the reviewer cannot push to the project's repository, or GitHub cannot say. */
async function requireRepoWrite(
  deps: ProjectAccessDeps,
  reviewer: Reviewer,
  { repo, org }: Project,
): Promise<void> {
  const { installationId, githubAccountId } = org;
  const canWrite =
    installationId !== null &&
    (await canWriteRepo(deps, reviewer, { installationId, githubAccountId }, repo));
  if (!canWrite) {
    throw new TargusError('forbidden', `changing this project needs write access to ${repo}`);
  }
}

/**
 * A project the reviewer may change: they are in its org and can push to its repository. A project
 * token sets the check of the repository's commits, so whoever can make one must be someone
 * GitHub already lets do that (ADR 0053).
 */
export async function requireProjectWrite(
  deps: ProjectAccessDeps,
  reviewer: Reviewer,
  projectId: string,
): Promise<Project> {
  const project = await requireProject(deps, reviewer, projectId);
  await requireRepoWrite(deps, reviewer, project);
  return project;
}

/** How long a page waits to hear from GitHub whether the reviewer may change the project. */
const patienceMs = 3000;

/** Why GitHub says no to a change of the project by the reviewer, or null. */
async function refusalOf(
  deps: ProjectAccessDeps,
  reviewer: Reviewer,
  project: Project,
): Promise<string | null> {
  try {
    await requireRepoWrite(deps, reviewer, project);
    return null;
  } catch (error) {
    if (error instanceof GitHubSilentError) return null;
    if (isTargusError(error) && error.code === 'forbidden') return error.message;
    throw error;
  }
}

/**
 * Why `requireProjectWrite` would refuse the reviewer, for a page that says so before anybody
 * tries. Null when it would not, and also when GitHub does not say, or not soon: that is no reason
 * to take the page away from someone, and every change is checked again.
 */
export async function readOnlyReason(
  deps: ProjectAccessDeps,
  reviewer: Reviewer,
  project: Project,
): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<null>((resolve) => {
    timer = setTimeout(resolve, patienceMs, null);
  });
  try {
    return await Promise.race([refusalOf(deps, reviewer, project), tooLate]);
  } finally {
    clearTimeout(timer);
  }
}
