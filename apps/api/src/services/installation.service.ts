import {
  TargusError,
  type AccessibleRepo,
  type CreateInstallationProjectRequest,
  type CreateProjectResponse,
  type InstallationSummary,
  type ListInstallationReposQuery,
  type ListInstallationReposResponse,
  type ListInstallationsResponse,
} from '@targus/core';

import type { Installation } from '../ports/project-repository.ts';
import type { ServiceDeps } from './deps.ts';
import { answerFromGitHub } from './github-answer.ts';
import { claimOrg } from './org.service.ts';
import type { Reviewer } from './principal.ts';
import { canWriteRepo } from './project-access.service.ts';
import { insertProject } from './project.service.ts';
import { visibleOrgs } from './visible-orgs.ts';

type InstallationDeps = Pick<
  ServiceDeps,
  'clock' | 'config' | 'github' | 'ids' | 'log' | 'memberships' | 'projects' | 'tokens'
>;

/**
 * The most private repositories one list asks GitHub about, one call each. With the calls before
 * them this stays under the 50 a Worker on the free plan may make per request.
 */
export const maxPrivateRepoChecks = 25;

/**
 * `GET /api/installations`: the App installations the reviewer already has a project under,
 * one per account, in account order, and where to install the App on another account.
 */
export async function listInstallations(
  deps: InstallationDeps,
  reviewer: Reviewer,
): Promise<ListInstallationsResponse> {
  const projects = await deps.projects.listAll();
  const { ids, incomplete } = await visibleOrgs(deps, reviewer, projects);
  const accounts = new Map<number, InstallationSummary>();
  for (const { orgId, org } of projects) {
    const { installationId, githubOrg: account } = org;
    if (installationId === null || !ids.has(orgId)) continue;
    accounts.set(installationId, { installationId, account });
  }
  const installations = [...accounts.values()].sort((a, b) =>
    a.account.localeCompare(b.account, 'en'),
  );
  return { installations, installUrl: deps.config.githubAppInstallUrl, incomplete };
}

/**
 * An installation the reviewer may make projects under: on their own account, or on an org they
 * are a member of. Asked of GitHub each time, since the account may have no org row to cache a
 * membership against yet. One the App does not have and one the reviewer has nothing to do with
 * get the same `not_found`, so trying ids does not reveal who uses targus.
 *
 * This is where someone who has just installed the App arrives, so it also brings the account's org
 * up to date: after a reinstall its projects open again (ADR 0053).
 */
async function requireInstallation(
  deps: InstallationDeps,
  { user }: Reviewer,
  installationId: number,
): Promise<Installation> {
  const account = await answerFromGitHub(deps, installationId, async () => {
    const found = await deps.github.installationAccount(installationId);
    if (found === null || found.id === user.githubId) return found;
    const member = { id: user.githubId, login: user.login };
    return (await deps.github.isOrgMember(installationId, found.login, member)) ? found : null;
  });
  if (account === null) {
    throw new TargusError(
      'not_found',
      'no such installation, or you are not a member of its account',
    );
  }
  const installation = { installationId, account };
  await claimOrg(deps, installation, { byLogin: false });
  return installation;
}

/**
 * The `repos` the reviewer can see on GitHub: every public one, and the private ones GitHub says
 * they can read, of which only the first `maxPrivateRepoChecks` are asked about.
 */
async function readableRepos(
  deps: InstallationDeps,
  { user }: Reviewer,
  { installationId, account }: Installation,
  repos: readonly AccessibleRepo[],
): Promise<{ readonly readable: readonly AccessibleRepo[]; readonly truncated: boolean }> {
  if (account.id === user.githubId) return { readable: repos, truncated: false };
  const hidden = repos.filter((repo) => repo.private);
  const asked = hidden.slice(0, maxPrivateRepoChecks);
  const permissions = await answerFromGitHub(deps, installationId, () =>
    deps.github.repoPermissions(
      installationId,
      { id: user.githubId, login: user.login },
      asked.map(({ repo }) => repo),
    ),
  );
  const allowed = new Set(asked.filter((_, index) => permissions[index] !== 'none'));
  return {
    readable: repos.filter((repo) => !repo.private || allowed.has(repo)),
    truncated: hidden.length > asked.length,
  };
}

/**
 * `GET /api/installations/:id/repos`: the repositories both the installation and the reviewer can
 * see and whose name has `search` in it, in name order, each with its project when it has one.
 */
export async function listInstallationRepos(
  deps: InstallationDeps,
  reviewer: Reviewer,
  installationId: number,
  { search }: ListInstallationReposQuery = { search: '' },
): Promise<ListInstallationReposResponse> {
  const installation = await requireInstallation(deps, reviewer, installationId);
  const all = await answerFromGitHub(deps, installationId, () =>
    deps.github.listInstallationRepos(installationId),
  );
  const matching = all
    .filter(({ repo }) => repo.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.repo.localeCompare(b.repo, 'en'));
  const { readable, truncated } = await readableRepos(deps, reviewer, installation, matching);
  const projects = new Map(
    (await deps.projects.listAll()).map((p) => [p.repo.toLowerCase(), p.id]),
  );
  return {
    account: installation.account.login,
    repos: readable.map(({ repo, defaultBranch }) => ({
      repo,
      defaultBranch,
      projectId: projects.get(repo.toLowerCase()) ?? null,
    })),
    truncated,
  };
}

/**
 * `POST /api/installations/:id/projects`: make a project for a repository the installation can
 * see and the reviewer can push to, named after the repository, on its default branch, under the
 * installation's account. The token is in the answer and nowhere else. `conflict` when the
 * repository already has a project.
 */
export async function createInstallationProject(
  deps: InstallationDeps,
  reviewer: Reviewer,
  installationId: number,
  request: CreateInstallationProjectRequest,
): Promise<CreateProjectResponse> {
  const { account } = await requireInstallation(deps, reviewer, installationId);
  const repos = await answerFromGitHub(deps, installationId, () =>
    deps.github.listInstallationRepos(installationId),
  );
  const found = repos.find(({ repo }) => repo.toLowerCase() === request.repo.toLowerCase());
  const target = { installationId, githubAccountId: account.id };
  if (found === undefined || !(await canWriteRepo(deps, reviewer, target, found.repo))) {
    // One answer for both, so it does not confirm that a private repository exists.
    throw new TargusError(
      'not_found',
      `the targus App on ${account.login} cannot see ${request.repo}, or you cannot push to it`,
    );
  }
  return insertProject(deps, {
    githubOrg: account.login,
    githubAccountId: account.id,
    installationId,
    repo: found.repo,
    name: found.repo.slice(found.repo.indexOf('/') + 1),
    defaultBranch: found.defaultBranch,
    createdBy: reviewer.user.id,
  });
}
