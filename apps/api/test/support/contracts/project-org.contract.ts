import { describe, expect, it } from 'vitest';

import type { MembershipRepository } from '../../../src/ports/membership-repository.ts';
import type { ProjectRepository } from '../../../src/ports/project-repository.ts';
import type { UserRepository } from '../../../src/ports/user-repository.ts';
import { newProject } from '../fixtures.ts';

/** The projects repository, with the users and membership cache that name its orgs. */
export interface ProjectOrgHarness {
  readonly projects: ProjectRepository;
  readonly users: UserRepository;
  readonly memberships: MembershipRepository;
}

type Harness = () => ProjectOrgHarness;

const at = new Date('2026-01-01T00:00:00.000Z');

/** Installation `installationId` on the account `login`, whose id is `id`. */
const on = (installationId: number, id: number, login: string) => ({
  installationId,
  account: { id, login },
});

async function sharesTheOrg({ projects }: ProjectOrgHarness): Promise<void> {
  const org = { githubOrg: 'po-shared', newOrgId: 'org-po-shared' };
  const first = await projects.create(newProject('po-org-1', org));
  const second = await projects.create(
    newProject('po-org-2', { ...org, newOrgId: 'org-unused', installationId: 9 }),
  );
  const third = await projects.create(
    newProject('po-org-3', { ...org, newOrgId: 'org-unused-2', installationId: null }),
  );

  expect(first.org).toEqual({
    githubOrg: 'po-shared',
    installationId: null,
    githubAccountId: null,
  });
  expect([second.orgId, third.orgId]).toEqual(['org-po-shared', 'org-po-shared']);
  expect(third.org).toEqual({ githubOrg: 'po-shared', installationId: 9, githubAccountId: null });
  // The org is one row: the project created before the installation id was known sees it too.
  expect((await projects.findById(first.id))?.org.installationId).toBe(9);
  expect((await projects.findByRepo(first.repo))?.org.installationId).toBe(9);
}

async function ignoresCase({ projects }: ProjectOrgHarness): Promise<void> {
  const first = await projects.create(
    newProject('po-case-1', { githubOrg: 'Po-Case', repo: 'Po-Case/App' }),
  );
  const second = await projects.create(
    newProject('po-case-2', { githubOrg: 'po-case', installationId: 12, repo: 'po-case/web' }),
  );

  // One org, spelled as it was first; the repository found in any case, spelled as it was stored.
  expect(second.orgId).toBe(first.orgId);
  expect(second.org).toEqual({ githubOrg: 'Po-Case', installationId: 12, githubAccountId: null });
  expect((await projects.findByRepo('po-case/APP'))?.repo).toBe('Po-Case/App');
}

async function makesOneOrgAtOnce({ projects }: ProjectOrgHarness): Promise<void> {
  const byLogin = ['a', 'b', 'c'].map((key) =>
    projects.create(newProject(`po-once-${key}`, { githubOrg: 'po-once' })),
  );
  const byAccount = ['d', 'e', 'f'].map((key) =>
    projects.create(
      newProject(`po-once-${key}`, {
        githubOrg: 'po-once-id',
        installationId: 51,
        githubAccountId: 5051,
      }),
    ),
  );

  for (const created of [byLogin, byAccount]) {
    const orgIds = (await Promise.all(created)).map((project) => project.orgId);
    expect(new Set(orgIds).size).toBe(1);
  }
}

/** The login of an org that renamed itself, taken by someone else with an installation. */
async function neverMovesAnOrgByLogin({ projects }: ProjectOrgHarness): Promise<void> {
  const org = { githubOrg: 'po-freed' };
  const old = await projects.create(newProject('po-old', { ...org, installationId: 61 }));

  const byLogin = await projects.create(newProject('po-new-1', { ...org, installationId: 62 }));
  const byAccount = await projects.create(
    newProject('po-new-2', { ...org, installationId: 63, githubAccountId: 5063 }),
  );

  expect(new Set([old.orgId, byLogin.orgId, byAccount.orgId]).size).toBe(3);
  expect((await projects.findById(old.id))?.org.installationId).toBe(61);
}

async function followsTheAccountId({ projects }: ProjectOrgHarness): Promise<void> {
  const known = { githubAccountId: 5071 };
  const first = await projects.create(
    newProject('po-id-1', { ...known, githubOrg: 'po-before', installationId: 71 }),
  );

  // The account renamed itself and reinstalled the App.
  const second = await projects.create(
    newProject('po-id-2', { ...known, githubOrg: 'po-after', installationId: 72 }),
  );

  expect(second.orgId).toBe(first.orgId);
  const org = { githubOrg: 'po-after', installationId: 72, githubAccountId: 5071 };
  expect(second.org).toEqual(org);
  expect((await projects.findById(first.id))?.org).toEqual(org);
}

async function findsTheOrgsOfAnInstallation({ projects }: ProjectOrgHarness): Promise<void> {
  const make = async (key: string, org: Parameters<typeof newProject>[1]) =>
    (await projects.create(newProject(key, org))).orgId;
  const known = await make('po-f-1', {
    githubOrg: 'po-f-old-name',
    installationId: 80,
    githubAccountId: 5081,
  });
  const sameInstallation = await make('po-f-2', { githubOrg: 'po-f-x', installationId: 81 });
  const sameLogin = await make('po-f-3', { githubOrg: 'PO-F' });
  // The login of another account that is known, and an org that has nothing in common.
  await make('po-f-4', { githubOrg: 'po-f', installationId: 82, githubAccountId: 5082 });
  await make('po-f-5', { githubOrg: 'po-f-y', installationId: 83 });

  const found = await projects.findOrgsFor(on(81, 5081, 'po-f'));

  expect(found.map((org) => org.orgId).sort()).toEqual([known, sameInstallation, sameLogin].sort());
  expect(found.find((org) => org.orgId === known)).toEqual({
    orgId: known,
    githubOrg: 'po-f-old-name',
    installationId: 80,
    githubAccountId: 5081,
  });
}

async function connectsAnOrg(harness: ProjectOrgHarness): Promise<void> {
  const { projects, users, memberships } = harness;
  const project = await projects.create(
    newProject('po-c-1', { githubOrg: 'po-c-old', installationId: 90 }),
  );
  const other = await projects.create(newProject('po-c-other'));
  const avatarUrl = 'https://avatars.test/9601';
  await users.upsertByGithubId({ id: 'po-user', githubId: 9601, login: 'u', avatarUrl, now: at });
  await memberships.set('po-user', project.orgId, false, at);
  await memberships.set('po-user', other.orgId, true, at);

  const left = await projects.connectOrg(project.orgId, on(91, 5091, 'po-c'));

  expect(left).toBe(project.orgId);
  expect((await projects.findById(project.id))?.org).toEqual({
    githubOrg: 'po-c',
    installationId: 91,
    githubAccountId: 5091,
  });
  // What was cached was asked through the old installation; other orgs keep their answers.
  expect(await memberships.get('po-user', project.orgId)).toBeNull();
  expect(await memberships.get('po-user', other.orgId)).toEqual({ member: true, checkedAt: at });
}

/** An account that was renamed before its id was known has two rows. */
async function makesTwoRowsOne(harness: ProjectOrgHarness): Promise<void> {
  const { projects, users, memberships } = harness;
  const known = await projects.create(
    newProject('po-m-1', { githubOrg: 'po-m-new', installationId: 95, githubAccountId: 5095 }),
  );
  const second = await projects.create(
    newProject('po-m-2', { githubOrg: 'po-m-old', installationId: 95 }),
  );
  const avatarUrl = 'https://avatars.test/9602';
  await users.upsertByGithubId({ id: 'po-user2', githubId: 9602, login: 'v', avatarUrl, now: at });
  for (const { orgId } of [known, second]) await memberships.set('po-user2', orgId, false, at);

  const left = await projects.connectOrg(second.orgId, on(95, 5095, 'po-m-new'));

  expect(left).toBe(known.orgId);
  for (const { id } of [known, second]) {
    const project = await projects.findById(id);
    expect(project?.orgId).toBe(known.orgId);
    expect(project?.org).toEqual(known.org);
  }
  expect((await memberships.listFor('po-user2')).size).toBe(0);
  expect(await projects.findOrgsFor(on(95, 5095, 'po-m-old'))).toHaveLength(1);
}

/** The org half of `ProjectRepository`, for the D1 and Postgres adapters and the double. */
export function describeProjectOrgContract(name: string, harness: Harness): void {
  describe(`${name} orgs`, () => {
    it('reuses an org by login, and every project of it sees an installation filled in', () =>
      sharesTheOrg(harness()));
    it('matches an org and a repository in any case, keeping the first spelling', () =>
      ignoresCase(harness()));
    it('makes one org for its first projects created at once', () => makesOneOrgAtOnce(harness()));
    it('leaves an org on another installation alone when its login is used again', () =>
      neverMovesAnOrgByLogin(harness()));
    it('knows an account by its id through a rename and a reinstall', () =>
      followsTheAccountId(harness()));
    it('finds the rows that are or may be the account of an installation', () =>
      findsTheOrgsOfAnInstallation(harness()));
    it('connects an org to its installation and forgets its cached memberships', () =>
      connectsAnOrg(harness()));
    it('makes two rows of one account into one, with the projects of both', () =>
      makesTwoRowsOne(harness()));
  });
}
