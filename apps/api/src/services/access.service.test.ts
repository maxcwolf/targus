import type { GitHubClient } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { createBuildRequest, newProject, sha } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { GitHubStatusError } from '../../test/support/unreachable-github.ts';
import { signInReviewer } from '../../test/support/in-memory-auth.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { NoopGitHubClient } from '../adapters/github-client.adapter.ts';
import { canAccessProject, requireBuildAccess, requireProjectAccess } from './access.service.ts';
import { createBuild } from './build.service.ts';

const minute = 60 * 1000;
const hour = 60 * minute;

async function setup(installationId: number | null = 42) {
  const github = createRecordingGitHub(['octocat']);
  const deps = createTestDeps({ github });
  const project = await deps.projects.create(newProject('acc', { installationId }));
  return { deps, github, project };
}

describe('canAccessProject', () => {
  it('asks GitHub once, then trusts a yes for an hour', async () => {
    const { deps, github, project } = await setup();
    const member = await signInReviewer(deps, 'octocat');

    expect(await canAccessProject(deps, member, project)).toBe(true);
    deps.clock.advance(hour - 1);
    expect(await canAccessProject(deps, member, project)).toBe(true);
    expect(github.membershipChecks).toEqual([{ org: 'org-acc', login: 'octocat' }]);

    deps.clock.advance(1);
    expect(await canAccessProject(deps, member, project)).toBe(true);
    expect(github.membershipChecks).toHaveLength(2);
  });

  it('trusts a no for a minute only, so someone who has just joined gets in', async () => {
    const members = { 'org-acc': [] as string[] };
    const github = createRecordingGitHub(members);
    const deps = createTestDeps({ github });
    const project = await deps.projects.create(newProject('acc', { installationId: 42 }));
    const joining = await signInReviewer(deps, 'newcomer');

    expect(await canAccessProject(deps, joining, project)).toBe(false);
    members['org-acc'].push('newcomer');
    deps.clock.advance(minute - 1);
    expect(await canAccessProject(deps, joining, project)).toBe(false);
    expect(github.membershipChecks).toHaveLength(1);

    deps.clock.advance(1);
    expect(await canAccessProject(deps, joining, project)).toBe(true);
  });

  it('refuses everyone when the org has no installation to check membership with', async () => {
    const { deps, github, project } = await setup(null);

    expect(await canAccessProject(deps, await signInReviewer(deps, 'octocat'), project)).toBe(
      false,
    );
    expect(github.membershipChecks).toEqual([]);
    expect(github.accountLookups).toEqual([]);
  });
});

describe('canAccessProject when names change hands (ADR 0053)', () => {
  it('asks about the login the org has now, and stores it', async () => {
    const github = createRecordingGitHub({ acme2: ['octocat'] }, { logins: { 42: 'acme2' } });
    const deps = createTestDeps({ github });
    const old = { githubOrg: 'acme', installationId: 42, githubAccountId: 7_000_042 };
    const project = await deps.projects.create(newProject('renamed', old));

    expect(await canAccessProject(deps, await signInReviewer(deps, 'octocat'), project)).toBe(true);

    expect(github.membershipChecks).toEqual([{ org: 'acme2', login: 'octocat' }]);
    expect((await deps.projects.findById(project.id))?.org.githubOrg).toBe('acme2');
  });

  it('lets nobody in through an installation that is on another account now', async () => {
    const github = createRecordingGitHub(['octocat'], { accounts: { 42: 666 } });
    const deps = createTestDeps({ github });
    const project = await deps.projects.create(
      newProject('moved', { installationId: 42, githubAccountId: 555 }),
    );

    expect(await canAccessProject(deps, await signInReviewer(deps, 'octocat'), project)).toBe(
      false,
    );
    expect(github.membershipChecks).toEqual([]);
    expect(deps.log.warnings).toEqual([
      { event: 'org_installation_stale', org: 'org-moved', installationId: 42 },
    ]);
    expect((await deps.projects.findById(project.id))?.org.githubAccountId).toBe(555);
  });

  it('checks a reviewer by GitHub id, whoever has the login they signed in with', async () => {
    // octocat (id 1007) signed in, then renamed themselves; the login is someone else's now.
    const github = createRecordingGitHub({ acme: ['octocat'] }, { renamed: { 1007: 'octo-2' } });
    const deps = createTestDeps({ github });
    const project = await deps.projects.create(
      newProject('a', { githubOrg: 'acme', installationId: 42 }),
    );

    expect(await canAccessProject(deps, await signInReviewer(deps, 'octocat'), project)).toBe(
      false,
    );
  });

  it('makes a second row of the same account one with the first', async () => {
    const github = createRecordingGitHub(['octocat'], { logins: { 42: 'acme' } });
    const deps = createTestDeps({ github });
    const known = await deps.projects.create(
      newProject('k', { githubOrg: 'acme', installationId: 42, githubAccountId: 7_000_042 }),
    );
    const second = await deps.projects.create(
      newProject('s', { githubOrg: 'acme-before', installationId: 42 }),
    );
    const member = await signInReviewer(deps, 'octocat');

    expect(await canAccessProject(deps, member, second)).toBe(true);

    expect((await deps.projects.findById(second.id))?.orgId).toBe(known.orgId);
    expect(await deps.memberships.get(member.user.id, known.orgId)).toMatchObject({ member: true });
  });
});

// octocat's personal account (GitHub id 583231) has installation 42; GitHub knows no org members.
const octocatId = 583231;
const ownedBy = () => createRecordingGitHub([], { accounts: { 42: octocatId } });

async function personal(github: GitHubClient) {
  const deps = createTestDeps({ github });
  const project = await deps.projects.create(
    newProject('solo', { githubOrg: 'OctoCat', installationId: 42 }),
  );
  return { deps, project };
}

describe('canAccessProject on a personal account (ADR 0012, 0024)', () => {
  it('treats the account owner, by GitHub id, as its one member without asking GitHub', async () => {
    const github = ownedBy();
    const { deps, project } = await personal(github);

    expect(
      await canAccessProject(deps, await signInReviewer(deps, 'octocat', octocatId), project),
    ).toBe(true);
    expect(await canAccessProject(deps, await signInReviewer(deps, 'outsider'), project)).toBe(
      false,
    );
    expect(github.membershipChecks).toEqual([{ org: 'OctoCat', login: 'outsider' }]);
  });

  it('keeps access for the owner after they rename their login', async () => {
    const github = ownedBy();
    const { deps, project } = await personal(github);
    const renamed = await signInReviewer(deps, 'octocat-renamed', octocatId);

    expect(await canAccessProject(deps, renamed, project)).toBe(true);
    expect(github.membershipChecks).toEqual([]);
  });

  it('denies another account that took over the old login', async () => {
    const { deps, project } = await personal(ownedBy());
    const squatter = await signInReviewer(deps, 'OctoCat', 999_999);

    expect(await canAccessProject(deps, squatter, project)).toBe(false);
    expect(deps.log.warnings).toEqual([]);
  });

  it('reads the account id from the installation once, then keeps it on the org', async () => {
    const github = ownedBy();
    const { deps, project } = await personal(github);
    const owner = await signInReviewer(deps, 'octocat', octocatId);
    expect(project.org.githubAccountId).toBeNull();

    expect(await canAccessProject(deps, owner, project)).toBe(true);
    const stored = await deps.projects.findById(project.id);
    expect(stored?.org.githubAccountId).toBe(octocatId);
    expect(await canAccessProject(deps, owner, stored ?? project)).toBe(true);
    expect(github.accountLookups).toEqual([42]);
  });
});

describe('canAccessProject while the account id is unknown (ADR 0024)', () => {
  it('answers nothing, stores nothing and tries again while GitHub cannot say', async () => {
    const recording = createRecordingGitHub(['octocat']);
    const github: GitHubClient = {
      ...recording,
      installationAccount: () => Promise.reject(new GitHubStatusError(403)),
    };
    const { deps, project } = await personal(github);

    await expect(
      canAccessProject(deps, await signInReviewer(deps, 'octocat', octocatId), project),
    ).rejects.toMatchObject({ status: 403 });
    expect((await deps.projects.findById(project.id))?.org.githubAccountId).toBeNull();
    expect(recording.membershipChecks).toEqual([]);
    expect(deps.memberships.all.size).toBe(0);
  });

  it('denies everyone with the no-op client, which knows no installation', async () => {
    const { deps, project } = await personal(new NoopGitHubClient());

    expect(
      await canAccessProject(deps, await signInReviewer(deps, 'octocat', octocatId), project),
    ).toBe(false);
    expect(deps.log.warnings).toMatchObject([
      { event: 'org_installation_stale', org: 'OctoCat', installationId: 42 },
    ]);
  });

  it('still needs an installation, as every project does', async () => {
    const github = ownedBy();
    const deps = createTestDeps({ github });
    const project = await deps.projects.create(
      newProject('solo-bare', { githubOrg: 'octocat', installationId: null }),
    );

    expect(
      await canAccessProject(deps, await signInReviewer(deps, 'octocat', octocatId), project),
    ).toBe(false);
    expect(github.accountLookups).toEqual([]);
  });
});

describe('requireProjectAccess', () => {
  it('lets the project token through and hides other projects behind not_found', async () => {
    const { deps, project } = await setup();
    const other = await deps.projects.create(newProject('acc-other'));

    await expect(
      requireProjectAccess(deps, { kind: 'project', project }, project),
    ).resolves.toBeUndefined();
    await expect(
      requireProjectAccess(deps, { kind: 'project', project: other }, project),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('forbids a reviewer outside the org', async () => {
    const { deps, project } = await setup();
    const outsider = await signInReviewer(deps, 'outsider');

    await expect(
      requireProjectAccess(deps, { kind: 'reviewer', reviewer: outsider }, project),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('says why nobody can open the projects of an org without an installation', async () => {
    const { deps, project } = await setup(null);
    const reviewer = await signInReviewer(deps, 'octocat');

    await expect(
      requireProjectAccess(deps, { kind: 'reviewer', reviewer }, project),
    ).rejects.toMatchObject({
      code: 'forbidden',
      message: expect.stringMatching(/until the targus GitHub App is installed/) as unknown,
    });
  });
});

describe('requireBuildAccess', () => {
  it('returns the build and its project, or not_found for an unknown build', async () => {
    const { deps, project } = await setup();
    const reviewer = await signInReviewer(deps, 'octocat');
    const { build } = await createBuild(deps, project, createBuildRequest(sha('a')));
    const principal = { kind: 'reviewer', reviewer } as const;

    const access = await requireBuildAccess(deps, principal, build.id);

    expect(access.project).toEqual(project);
    expect(access.build).toMatchObject({ id: build.id, status: 'in_progress' });
    await expect(requireBuildAccess(deps, principal, 'nope')).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('answers not_found when the build points at a project that no longer exists', async () => {
    const { deps, project } = await setup();
    const { build } = await createBuild(deps, project, createBuildRequest(sha('a')));
    deps.projects.all.splice(0);

    await expect(
      requireBuildAccess(deps, { kind: 'project', project }, build.id),
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});
