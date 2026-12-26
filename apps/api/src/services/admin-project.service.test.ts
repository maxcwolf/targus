import { describe, expect, it } from 'vitest';

import { newProject } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { createTestDeps, testConfig } from '../../test/support/in-memory.ts';
import { connectInstallation, createProject } from './admin-project.service.ts';
import { authenticateProjectToken } from './auth.service.ts';
import { resetProjectTokens } from './project-token.service.ts';

const config = { ...testConfig, githubApp: { appId: '1', privateKey: 'key' } };

/** A server with the GitHub App: installation 7 is on `Acme`, 8 on `globex`, 9 is none. */
const withApp = () =>
  createTestDeps({
    config,
    github: createRecordingGitHub(['octocat'], { logins: { 7: 'Acme', 8: 'globex', 9: null } }),
  });

const request = {
  githubOrg: 'acme',
  installationId: 7,
  repo: 'acme/app',
  name: 'app',
  defaultBranch: 'main',
};
const acme = { githubOrg: 'Acme', installationId: 7, githubAccountId: 7_000_007 };

describe('createProject with the GitHub App configured', () => {
  it('knows the org by the account GitHub says the installation is on', async () => {
    const deps = withApp();

    const { project } = await createProject(deps, request);

    expect((await deps.projects.findById(project.id))?.org).toEqual(acme);
  });

  it('refuses an installation that is on another account, or that does not exist', async () => {
    const deps = withApp();

    await expect(createProject(deps, { ...request, installationId: 8 })).rejects.toMatchObject({
      code: 'bad_request',
      message: 'installation 8 is on globex, not on acme',
    });
    await expect(createProject(deps, { ...request, installationId: 9 })).rejects.toMatchObject({
      code: 'bad_request',
      message: 'the GitHub App has no installation 9',
    });
    expect(deps.projects.all).toEqual([]);
  });

  it('connects the org it made earlier without an installation', async () => {
    const deps = withApp();
    const first = await createProject(deps, { ...request, installationId: null });

    const second = await createProject(deps, { ...request, repo: 'acme/web' });

    expect(second.project.orgId).toBe(first.project.orgId);
    expect((await deps.projects.findById(first.project.id))?.org).toEqual(acme);
  });
});

describe('connectInstallation', () => {
  const connect = { repo: 'acme/app', githubOrg: 'acme', installationId: 7 };

  it('connects a project made without an installation, or whose installation is gone', async () => {
    for (const installationId of [null, 9]) {
      const deps = withApp();
      const project = await deps.projects.create(
        newProject('p', { githubOrg: 'acme', repo: 'acme/app', installationId }),
      );

      const response = await connectInstallation(deps, connect);

      expect(response.project).toMatchObject({ id: project.id, githubOrg: 'Acme' });
      expect((await deps.projects.findById(project.id))?.org).toEqual(acme);
    }
  });

  it('refuses another account, a wrong login and an unknown repository', async () => {
    const deps = withApp();
    await createProject(deps, request);

    await expect(
      connectInstallation(deps, { ...connect, githubOrg: 'globex', installationId: 8 }),
    ).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      connectInstallation(deps, { ...connect, installationId: 8 }),
    ).rejects.toMatchObject({ code: 'bad_request' });
    await expect(connectInstallation(deps, { ...connect, repo: 'acme/x' })).rejects.toMatchObject({
      code: 'not_found',
    });
    expect(deps.projects.all[0]?.org).toEqual(acme);
  });
});

describe('resetProjectTokens', () => {
  it('replaces every token of the project with one new one', async () => {
    const deps = withApp();
    const { project, token: old } = await createProject(deps, request);

    const { token, projectToken } = await resetProjectTokens(deps, 'Acme/App');

    expect(projectToken).toMatchObject({ name: 'Set by an admin', createdBy: null });
    expect((await authenticateProjectToken(deps, token)).id).toBe(project.id);
    await expect(authenticateProjectToken(deps, old)).rejects.toMatchObject({
      code: 'unauthorized',
    });
    await expect(resetProjectTokens(deps, 'acme/none')).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});
