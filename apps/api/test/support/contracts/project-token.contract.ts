import { describe, expect, it } from 'vitest';

import type { ProjectRepository } from '../../../src/ports/project-repository.ts';
import type { ProjectTokenRepository } from '../../../src/ports/project-token-repository.ts';
import type { UserRepository } from '../../../src/ports/user-repository.ts';
import { isForeignKeyViolation } from '../d1-semantics.ts';
import { newProject, newToken } from '../fixtures.ts';

/** A tokens repository, with the projects and users its rows name, all of the same kind. */
export interface ProjectTokenHarness {
  readonly tokens: ProjectTokenRepository;
  readonly projects: ProjectRepository;
  readonly users: UserRepository;
}

type Harness = () => ProjectTokenHarness;

const at = new Date('2026-03-01T00:00:00.000Z');
const later = new Date('2026-03-02T00:00:00.000Z');

async function findsLiveTokens({ tokens, projects }: ProjectTokenHarness): Promise<void> {
  const project = await projects.create(newProject('tc-live'));
  await tokens.create(project.id, newToken('tc-live-2'), at);

  expect(await tokens.findLive('token-hash-tc-live')).toEqual({
    id: 'token-tc-live',
    lastUsedAt: null,
    project,
  });
  expect((await tokens.findLive('token-hash-tc-live-2'))?.project).toEqual(project);
  expect(await tokens.findLive('token-hash-tc-none')).toBeNull();

  await tokens.markUsed('token-tc-live-2', later);
  expect((await tokens.findLive('token-hash-tc-live-2'))?.lastUsedAt).toEqual(later);
  expect((await tokens.findLive('token-hash-tc-live'))?.lastUsedAt).toBeNull();
}

async function listsNewestFirst({ tokens, projects, users }: ProjectTokenHarness): Promise<void> {
  const project = await projects.create(newProject('tc-list'));
  await projects.create(newProject('tc-list-other'));
  const avatarUrl = 'https://avatars.test/9701';
  await users.upsertByGithubId({ id: 'tc-user', githubId: 9701, login: 'tc', avatarUrl, now: at });
  const second = { ...newToken('tc-list-2'), name: 'CI', hint: 'wxyz', createdBy: 'tc-user' };
  await tokens.create(project.id, second, at);
  await tokens.markUsed(second.id, later);
  await tokens.revoke(project.id, second.id, later);

  expect(await tokens.list(project.id)).toEqual([
    {
      id: 'token-tc-list-2',
      name: 'CI',
      hint: 'wxyz',
      createdBy: 'tc',
      createdAt: at,
      lastUsedAt: later,
      revokedAt: later,
    },
    {
      id: 'token-tc-list',
      name: 'Default',
      hint: 'abcd',
      createdBy: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      lastUsedAt: null,
      revokedAt: null,
    },
  ]);
  expect(await tokens.list('project-tc-none')).toEqual([]);
}

async function revokesOne({ tokens, projects }: ProjectTokenHarness): Promise<void> {
  const project = await projects.create(newProject('tc-rev'));
  const other = await projects.create(newProject('tc-rev-other'));
  await tokens.create(project.id, newToken('tc-rev-2'), at);

  expect(await tokens.revoke(other.id, 'token-tc-rev', at)).toBe(false);
  expect(await tokens.findLive('token-hash-tc-rev')).not.toBeNull();
  expect(await tokens.revoke(project.id, 'token-tc-rev', at)).toBe(true);
  expect(await tokens.findLive('token-hash-tc-rev')).toBeNull();
  expect(await tokens.findLive('token-hash-tc-rev-2')).not.toBeNull();

  // Again: still true, and the first time stays.
  expect(await tokens.revoke(project.id, 'token-tc-rev', later)).toBe(true);
  const revoked = (await tokens.list(project.id)).find(({ id }) => id === 'token-tc-rev');
  expect(revoked?.revokedAt).toEqual(at);

  await tokens.revokeAll(project.id, later);
  expect(await tokens.findLive('token-hash-tc-rev-2')).toBeNull();
  expect(await tokens.findLive('token-hash-tc-rev-other')).not.toBeNull();
  expect((await tokens.list(project.id)).map(({ revokedAt }) => revokedAt)).toEqual([later, at]);
}

async function followsTheProject({ tokens, projects }: ProjectTokenHarness): Promise<void> {
  const project = await projects.create(newProject('tc-gone'));

  await projects.markDeleted(project.id, at);

  expect(await tokens.findLive('token-hash-tc-gone')).toBeNull();
  await expect(tokens.create('project-tc-none', newToken('tc-orphan'), at)).rejects.toSatisfy(
    isForeignKeyViolation,
  );
}

/** The contract of `ProjectTokenRepository`, for the D1 and Postgres adapters and the double. */
export function describeProjectTokenContract(name: string, harness: Harness): void {
  describe(`${name} project tokens`, () => {
    it('finds the project of any of its tokens, and when the token was last used', () =>
      findsLiveTokens(harness()));
    it('lists a project’s tokens newest first, with who made them', () =>
      listsNewestFirst(harness()));
    it('revokes one token or all of a project, and never another project’s', () =>
      revokesOne(harness()));
    it('finds no token of a deleted project, and stores none for a missing one', () =>
      followsTheProject(harness()));
  });
}
