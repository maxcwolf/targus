import {
  CreateProjectResponse,
  ListInstallationReposResponse,
  type RepoPermission,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import { newProject } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { signInReviewer } from '../../test/support/in-memory-auth.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { createUnreachableGitHub } from '../../test/support/unreachable-github.ts';
import {
  createInstallationProject,
  listInstallationRepos,
  listInstallations,
  maxPrivateRepoChecks,
} from './installation.service.ts';

const repos = [
  { repo: 'acme/web', defaultBranch: 'trunk', private: false },
  { repo: 'acme/app', defaultBranch: 'main', private: true },
];

/** Installation 7 is on the org `acme` (octocat is a member); 8 is on mona's own account. */
async function setup(permissions: Record<string, Record<string, RepoPermission>> = {}) {
  const github = createRecordingGitHub(
    { acme: ['octocat'] },
    {
      logins: { 7: 'acme', 8: 'mona', 9: null },
      accounts: { 8: 4242 },
      repos: { 7: repos, 8: [{ repo: 'mona/notes', defaultBranch: 'main', private: true }] },
      permissions,
    },
  );
  const deps = createTestDeps({ github });
  const member = await signInReviewer(deps, 'octocat');
  const outsider = await signInReviewer(deps, 'outsider');
  const mona = await signInReviewer(deps, 'mona', 4242);
  return { deps, github, member, outsider, mona };
}

describe('listInstallationRepos', () => {
  it('lists the repositories an installation can see, in name order, with their projects', async () => {
    const { deps, member } = await setup();
    const existing = await deps.projects.create(
      newProject('web', { githubOrg: 'acme', installationId: 7, repo: 'acme/web' }),
    );

    const response = await listInstallationRepos(deps, member, 7);

    expect(ListInstallationReposResponse.parse(response)).toEqual(response);
    expect(response).toEqual({
      account: 'acme',
      repos: [
        { repo: 'acme/app', defaultBranch: 'main', projectId: null },
        { repo: 'acme/web', defaultBranch: 'trunk', projectId: existing.id },
      ],
      truncated: false,
    });
  });

  it('finds the project of a repository whatever its case, as GitHub does', async () => {
    const { deps, member } = await setup();
    const existing = await deps.projects.create(
      newProject('web', { githubOrg: 'acme', installationId: 7, repo: 'Acme/Web' }),
    );

    const { repos } = await listInstallationRepos(deps, member, 7);

    expect(repos.map((repo) => repo.projectId)).toEqual([null, existing.id]);
  });

  it('is for members of the account, its owner when it is a personal one', async () => {
    const { deps, github, member, outsider, mona } = await setup();
    // The same answer whether the installation exists or not, so ids cannot be tried out.
    const notFound = {
      code: 'not_found',
      message: 'no such installation, or you are not a member of its account',
    };

    await expect(listInstallationRepos(deps, outsider, 7)).rejects.toMatchObject(notFound);
    await expect(listInstallationRepos(deps, member, 8)).rejects.toMatchObject(notFound);
    expect((await listInstallationRepos(deps, mona, 8)).repos.map((r) => r.repo)).toEqual([
      'mona/notes',
    ]);
    // An owner sees all of their repositories, so nothing is asked.
    expect(github.permissionChecks).toEqual([]);
    await expect(listInstallationRepos(deps, member, 9)).rejects.toMatchObject(notFound);
  });
});

describe('listInstallationRepos and private repositories', () => {
  it('leaves out the private repositories the reviewer cannot read on GitHub', async () => {
    const { deps, member } = await setup({ 'acme/app': { octocat: 'none' } });

    const response = await listInstallationRepos(deps, member, 7);

    expect(response.repos.map(({ repo }) => repo)).toEqual(['acme/web']);
    expect(response.truncated).toBe(false);
  });

  it('asks about a limited number, says so, and finds the rest by name', async () => {
    const count = maxPrivateRepoChecks + 5;
    const many = Array.from({ length: count }, (_, index) => ({
      repo: `acme/service-${String(index).padStart(2, '0')}`,
      defaultBranch: 'main',
      private: true,
    }));
    const github = createRecordingGitHub(['octocat'], {
      logins: { 7: 'acme' },
      repos: { 7: many },
    });
    const deps = createTestDeps({ github });
    const member = await signInReviewer(deps, 'octocat');

    const all = await listInstallationRepos(deps, member, 7);
    expect(all.repos).toHaveLength(maxPrivateRepoChecks);
    expect(all.truncated).toBe(true);
    expect(github.permissionChecks).toHaveLength(maxPrivateRepoChecks);

    const found = await listInstallationRepos(deps, member, 7, { search: 'SERVICE-29' });
    expect(found.repos.map(({ repo }) => repo)).toEqual(['acme/service-29']);
    expect(found.truncated).toBe(false);
  });
});

describe('createInstallationProject', () => {
  it('makes a project for the repository and answers its token once', async () => {
    const { deps, github, member } = await setup();

    const response = await createInstallationProject(deps, member, 7, { repo: 'acme/web' });

    expect(CreateProjectResponse.parse(response)).toEqual(response);
    expect(response.project).toMatchObject({
      repo: 'acme/web',
      name: 'web',
      defaultBranch: 'trunk',
    });
    const stored = await deps.projects.findById(response.project.id);
    expect(stored?.org).toEqual({
      githubOrg: 'acme',
      installationId: 7,
      githubAccountId: 7_000_007,
    });
    const token = await deps.projectTokens.findLive(await deps.tokens.hash(response.token));
    expect(token?.project).toEqual(stored);
    expect((await deps.projectTokens.list(response.project.id))[0]?.createdBy).toBe('octocat');
    expect(github.permissionChecks).toEqual([{ repo: 'acme/web', login: 'octocat' }]);
  });

  it('refuses a repository the installation cannot see, or that already has a project', async () => {
    const { deps, member } = await setup();
    await createInstallationProject(deps, member, 7, { repo: 'acme/app' });

    await expect(
      createInstallationProject(deps, member, 7, { repo: 'acme/secret' }),
    ).rejects.toMatchObject({
      code: 'not_found',
      message: 'the targus App on acme cannot see acme/secret, or you cannot push to it',
    });
    await expect(
      createInstallationProject(deps, member, 7, { repo: 'acme/app' }),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(deps.projects.all).toHaveLength(1);
  });

  it('refuses a non-member, and an installation the App does not have', async () => {
    const { deps, member, outsider } = await setup();
    const request = { repo: 'acme/web' };

    await expect(createInstallationProject(deps, outsider, 7, request)).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(createInstallationProject(deps, member, 9, request)).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(deps.projects.all).toEqual([]);
  });
});

describe('createInstallationProject permission', () => {
  it('needs write access to the repository, since the token can set its commit statuses', async () => {
    for (const permission of ['none', 'read'] as const) {
      const { deps, member } = await setup({ 'acme/web': { octocat: permission } });

      await expect(
        createInstallationProject(deps, member, 7, { repo: 'acme/web' }),
      ).rejects.toMatchObject({
        code: 'not_found',
        message: 'the targus App on acme cannot see acme/web, or you cannot push to it',
      });
      expect(deps.projects.all).toEqual([]);
    }
  });

  it('lets the owner of a personal account make one without asking', async () => {
    const { deps, github, mona } = await setup();

    const { project } = await createInstallationProject(deps, mona, 8, { repo: 'Mona/Notes' });

    expect(project.repo).toBe('mona/notes');
    expect(github.permissionChecks).toEqual([]);
  });

  it('makes one project of two requests at once, and says conflict to the other', async () => {
    const { deps, member } = await setup();
    const create = () => createInstallationProject(deps, member, 7, { repo: 'acme/web' });

    const results = await Promise.allSettled([create(), create()]);

    const refused = results.filter((result) => result.status === 'rejected');
    expect(refused.map((result) => result.reason as unknown)).toEqual([
      expect.objectContaining({
        code: 'conflict',
        message: 'a project for acme/web already exists',
      }),
    ]);
  });
});

describe('listInstallations', () => {
  it('lists each account the reviewer has a project under once, in account order', async () => {
    const github = createRecordingGitHub({ acme: ['octocat'], zeta: ['octocat'], other: [] });
    const deps = createTestDeps({ github });
    const member = await signInReviewer(deps, 'octocat');
    const outsider = await signInReviewer(deps, 'outsider');
    for (const [key, githubOrg, installationId] of [
      ['z', 'zeta', 3],
      ['a1', 'acme', 7],
      ['a2', 'acme', 7],
      ['o', 'other', 5],
      ['none', 'bare', null],
    ] as const) {
      await deps.projects.create(newProject(key, { githubOrg, installationId }));
    }

    expect(await listInstallations(deps, member)).toEqual({
      installations: [
        { installationId: 7, account: 'acme' },
        { installationId: 3, account: 'zeta' },
      ],
      installUrl: 'https://github.test/apps/targus-test/installations/new',
      incomplete: false,
    });
    expect((await listInstallations(deps, outsider)).installations).toEqual([]);
  });

  it('leaves out an account whose membership cannot be checked, and says so in the log', async () => {
    const github = createUnreachableGitHub(['octocat'], ['acme']);
    const deps = createTestDeps({ github });
    const member = await signInReviewer(deps, 'octocat');
    await deps.projects.create(newProject('a', { githubOrg: 'acme', installationId: 7 }));
    await deps.projects.create(newProject('b', { githubOrg: 'beta', installationId: 8 }));

    const { installations } = await listInstallations(deps, member);

    expect(installations).toEqual([{ installationId: 8, account: 'beta' }]);
  });
});
