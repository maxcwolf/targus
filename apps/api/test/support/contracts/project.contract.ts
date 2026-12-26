import { describe, expect, it } from 'vitest';

import { RepoTakenError, type ProjectRepository } from '../../../src/ports/project-repository.ts';
import { newProject, newToken } from '../fixtures.ts';

/** A projects repository, D1's or the double's, called once per test. */
type Harness = () => ProjectRepository;

async function findsByEveryKey(repository: ProjectRepository): Promise<void> {
  const created = await repository.create(newProject('pc-find', { installationId: 77 }));

  expect(created).toEqual({
    id: 'project-pc-find',
    orgId: 'org-pc-find',
    repo: 'org-pc-find/app',
    name: 'App pc-find',
    defaultBranch: 'main',
    maxDiffPixels: null,
    prComments: false,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    org: { githubOrg: 'org-pc-find', installationId: 77, githubAccountId: null },
  });
  expect(await repository.findById('project-pc-find')).toEqual(created);
  expect(await repository.findByRepo('org-pc-find/app')).toEqual(created);
  expect(await repository.findById('nope')).toBeNull();
  expect(await repository.findByRepo('nope/nope')).toBeNull();
}

async function rejectsClashes(repository: ProjectRepository): Promise<void> {
  const first = await repository.create(newProject('pc-dup'));
  const clashes = [
    newProject('pc-dup-id', { id: first.id }),
    newProject('pc-dup-repo', { repo: first.repo }),
    newProject('pc-dup-repo-case', { repo: first.repo.toUpperCase() }),
    newProject('pc-dup-token', { token: newToken('pc-dup-token', 'token-hash-pc-dup') }),
  ];

  for (const clash of clashes) await expect(repository.create(clash)).rejects.toThrow();

  expect(await repository.findById(first.id)).toEqual(first);
  expect(await repository.findByRepo(first.repo)).toEqual(first);
  expect(await repository.findById('project-pc-dup-repo')).toBeNull();
}

async function listsByName(repository: ProjectRepository): Promise<void> {
  const named = [
    ['pc-l-b', 'pc-list b'],
    ['pc-l-t2', 'pc-list tie'],
    ['pc-l-upper', 'pc-list B'],
    ['pc-l-t1', 'pc-list tie'],
    ['pc-l-a', 'pc-list a'],
  ] as const;
  for (const [key, name] of named) await repository.create(newProject(key, { name }));

  const listed = (await repository.listAll()).filter((p) => p.name.startsWith('pc-list'));

  // Text compares by code unit, as SQLite does: upper case sorts before lower case.
  expect(listed.map((project) => project.id)).toEqual(
    ['pc-l-upper', 'pc-l-a', 'pc-l-b', 'pc-l-t1', 'pc-l-t2'].map((key) => `project-${key}`),
  );
}

async function changesSettings(repository: ProjectRepository): Promise<void> {
  const created = await repository.create(newProject('pc-set'));

  const changed = await repository.update(created.id, {
    name: 'Renamed',
    maxDiffPixels: 0,
    prComments: true,
    defaultBranch: undefined,
  });

  const expected = { ...created, name: 'Renamed', maxDiffPixels: 0, prComments: true };
  expect(changed).toEqual(expected);
  expect(await repository.findById(created.id)).toEqual(expected);
  expect(await repository.update(created.id, { maxDiffPixels: null })).toEqual({
    ...expected,
    maxDiffPixels: null,
  });
  expect(await repository.update('project-pc-none', { name: 'x' })).toBeNull();
}

async function deletesAProject(repository: ProjectRepository): Promise<void> {
  const { id, repo } = await repository.create(newProject('pc-gone'));

  await repository.markDeleted(id, new Date('2026-02-01T00:00:00.000Z'));

  expect(await repository.findById(id)).toBeNull();
  expect(await repository.findByRepo(repo)).toBeNull();
  expect(await repository.update(id, { name: 'x' })).toBeNull();
  expect((await repository.listAll()).map((project) => project.id)).not.toContain(id);
  const again = await repository.create(newProject('pc-gone-2', { repo }));
  expect((await repository.findByRepo(repo))?.id).toBe(again.id);
}

/** Two requests that both found the repository free. */
async function namesTheTakenRepository(repository: ProjectRepository): Promise<void> {
  const twice = ['pc-race-1', 'pc-race-2'].map((key) =>
    repository.create(newProject(key, { githubOrg: 'pc-race', repo: 'pc-race/app' })),
  );

  const results = await Promise.allSettled(twice);

  const refused = results.filter((result) => result.status === 'rejected');
  expect(refused).toHaveLength(1);
  expect(refused[0]?.reason).toBeInstanceOf(RepoTakenError);
}

/** The contract of `ProjectRepository` without its orgs, for the adapters and the double. */
export function describeProjectContract(name: string, harness: Harness): void {
  describe(`${name} projects`, () => {
    it('creates a project and finds it by id and repo', () => findsByEveryKey(harness()));
    it('rejects a project whose id, repo or token hash is taken, keeping the first', () =>
      rejectsClashes(harness()));
    it('says so when the repository was taken, also by a request at the same moment', () =>
      namesTheTakenRepository(harness()));
    it('changes the settings that are given, and only those', () => changesSettings(harness()));
    it('finds a deleted project no more, and frees its repository', () =>
      deletesAProject(harness()));
    it('lists every project by name as SQLite compares text, then by id', () =>
      listsByName(harness()));
  });
}
