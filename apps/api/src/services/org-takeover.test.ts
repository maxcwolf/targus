import { describe, expect, it } from 'vitest';

import { newProject } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { signInReviewer } from '../../test/support/in-memory-auth.ts';
import { createTestDeps, type TestDeps } from '../../test/support/in-memory.ts';
import { GitHubStatusError } from '../../test/support/unreachable-github.ts';
import { requireProjectAccess } from './access.service.ts';
import { createInstallationProject, listInstallationRepos } from './installation.service.ts';
import type { Reviewer } from './principal.ts';
import type { Project } from '../ports/project-repository.ts';

// Who gets an org's projects when its login or its installation changes (ADR 0053).

const open = (deps: TestDeps, reviewer: Reviewer, { id }: Project): Promise<string> =>
  deps.projects.findById(id).then((project) =>
    project === null
      ? 'gone'
      : requireProjectAccess(deps, { kind: 'reviewer', reviewer }, project).then(
          () => 'open',
          (error: unknown) => (error as { code: string }).code,
        ),
  );

/**
 * The org `acme`, on installation 7, renamed itself `acme-inc`. Someone else, `mallory`, took the
 * login `acme` and installed the App on it as installation 66.
 */
async function freedLogin(oldAccountId: number | null) {
  const github = createRecordingGitHub(
    { acme: ['mallory'], 'acme-inc': ['octocat'] },
    {
      logins: { 7: 'acme-inc', 66: 'acme' },
      repos: { 66: [{ repo: 'acme/site', defaultBranch: 'main', private: false }] },
    },
  );
  const deps = createTestDeps({ github });
  const old = await deps.projects.create(
    newProject('old', {
      githubOrg: 'acme',
      installationId: 7,
      githubAccountId: oldAccountId,
      repo: 'acme/app',
    }),
  );
  const mallory = await signInReviewer(deps, 'mallory');
  const octocat = await signInReviewer(deps, 'octocat', 2002);
  return { deps, github, old, mallory, octocat };
}

describe('the login of an org that was taken over', () => {
  it.each([
    ['known', 7_000_007],
    ['not read yet', null],
  ])('gives its new holder nothing when the old account id is %s', async (_, accountId) => {
    const { deps, old, mallory, octocat } = await freedLogin(accountId);

    const created = await createInstallationProject(deps, mallory, 66, { repo: 'acme/site' });

    expect(created.project.orgId).not.toBe(old.orgId);
    expect(await open(deps, mallory, old)).toBe('forbidden');
    expect(await open(deps, octocat, old)).toBe('open');
    expect((await deps.projects.findById(old.id))?.org).toEqual({
      githubOrg: 'acme-inc',
      installationId: 7,
      githubAccountId: 7_000_007,
    });
  });

  it('leaves a row alone whose installation is gone or cannot be read', async () => {
    for (const answer of [() => Promise.resolve(null), () => Promise.reject(new Error('down'))]) {
      const { deps, github, old, mallory } = await freedLogin(null);
      const installationAccount = (id: number) =>
        id === 7 ? answer() : github.installationAccount(id);
      const failing = { ...deps, github: { ...github, installationAccount } };

      await createInstallationProject(failing, mallory, 66, { repo: 'acme/site' });

      expect((await deps.projects.findById(old.id))?.org).toMatchObject({ installationId: 7 });
      expect(await open(failing, mallory, old)).toBe('forbidden');
    }
  });
});

describe('an App that was reinstalled', () => {
  /** `beta` was on installation 7, which is gone; it is on 8 now. */
  async function reinstalled() {
    const github = createRecordingGitHub(['octocat'], {
      logins: { 7: null, 8: 'beta' },
      accounts: { 8: 500 },
      repos: { 8: [{ repo: 'beta/app', defaultBranch: 'main', private: false }] },
    });
    const deps = createTestDeps({ github });
    const project = await deps.projects.create(
      newProject('beta', {
        githubOrg: 'beta',
        installationId: 7,
        githubAccountId: 500,
        repo: 'beta/app',
      }),
    );
    return { deps, project, member: await signInReviewer(deps, 'octocat') };
  }

  it('opens its projects again once a member has come back from the install', async () => {
    const { deps, project, member } = await reinstalled();
    expect(await open(deps, member, project)).toBe('forbidden');

    const { repos } = await listInstallationRepos(deps, member, 8);

    expect(repos).toEqual([{ repo: 'beta/app', defaultBranch: 'main', projectId: project.id }]);
    // At once, although "not a member" was cached a moment ago.
    expect(await open(deps, member, project)).toBe('open');
    expect((await deps.projects.findById(project.id))?.org.installationId).toBe(8);
  });

  it('is not repaired by someone who is not a member', async () => {
    const { deps, project } = await reinstalled();
    const stranger = await signInReviewer(deps, 'stranger');

    await expect(listInstallationRepos(deps, stranger, 8)).rejects.toMatchObject({
      code: 'not_found',
    });

    expect((await deps.projects.findById(project.id))?.org.installationId).toBe(7);
  });
});

describe('a project an admin made without an installation', () => {
  it('is not claimed by its login alone, and says who can connect it', async () => {
    const github = createRecordingGitHub(['octocat'], {
      logins: { 7: 'acme' },
      repos: { 7: [{ repo: 'acme/app', defaultBranch: 'main', private: false }] },
    });
    const deps = createTestDeps({ github });
    const project = await deps.projects.create(
      newProject('bare', { githubOrg: 'acme', repo: 'acme/app' }),
    );
    const member = await signInReviewer(deps, 'octocat');

    await listInstallationRepos(deps, member, 7);

    expect((await deps.projects.findById(project.id))?.org.installationId).toBeNull();
    expect(await open(deps, member, project)).toBe('forbidden');
  });
});

describe('an installation GitHub will not answer for', () => {
  const repos = { 7: [{ repo: 'acme/app', defaultBranch: 'main', private: true }] };

  it.each([
    [403, /may be suspended or lack a permission/],
    [500, /cannot be checked right now/],
  ])('answers forbidden with advice, not a 500, for a GitHub %i', async (status, message) => {
    const github = createRecordingGitHub(['octocat'], { logins: { 7: 'acme' }, repos });
    const refuse = () => Promise.reject(new GitHubStatusError(status));
    const broken = [
      { ...github, isOrgMember: refuse },
      { ...github, listInstallationRepos: refuse },
      { ...github, repoPermissions: refuse },
    ];
    for (const client of broken) {
      const deps = createTestDeps({ github: client });
      const member = await signInReviewer(deps, 'octocat');

      await expect(listInstallationRepos(deps, member, 7)).rejects.toMatchObject({
        code: 'forbidden',
        // The account is not named: membership of it could not be established.
        message: expect.not.stringContaining('acme') as unknown,
      });
      await expect(
        createInstallationProject(deps, member, 7, { repo: 'acme/app' }),
      ).rejects.toThrow(message);
      expect(deps.log.warnings[0]).toEqual({
        event: 'installation_unchecked',
        installationId: 7,
        reason: `github ${String(status)}`,
      });
    }
  });
});
