import type { NewBuild } from '@targus/core';
import { describe, expect, it } from 'vitest';

import type {
  BranchScope,
  BuildFilter,
  BuildRecord,
  NewsLine,
} from '../../../src/ports/build-repository.ts';
import { newBuild } from '../fixtures.ts';
import type { BuildHarness } from './build-harness.ts';

// What the review UI finds builds with: filters, the newest of a branch, and the branches.

type Harness = () => BuildHarness;

/** A project with these builds, numbered from 1. */
async function seed(
  { repository, seedProject }: BuildHarness,
  key: string,
  builds: readonly Partial<NewBuild>[],
): Promise<string> {
  const projectId = await seedProject(key);
  for (const [index, overrides] of builds.entries()) {
    await repository.create(newBuild(`${projectId}-${String(index + 1)}`, projectId, overrides));
  }
  return projectId;
}

const numbers = (builds: readonly BuildRecord[]): number[] => builds.map((build) => build.number);

const mixed: readonly Partial<NewBuild>[] = [
  { branch: 'main', status: 'passed' },
  { branch: 'dev', status: 'pending', prNumber: 7 },
  { branch: 'dev', status: 'pending', prNumber: 7, platform: 'web' },
  { branch: 'dev', status: 'accepted', prNumber: 8 },
  { branch: 'Dev', status: 'pending' },
];

const filters: readonly { filter: BuildFilter; expected: number[] }[] = [
  { filter: {}, expected: [5, 4, 3, 2, 1] },
  { filter: { branch: 'dev' }, expected: [4, 3, 2] },
  { filter: { platform: 'web' }, expected: [3] },
  { filter: { status: 'pending' }, expected: [5, 3, 2] },
  { filter: { prNumber: 7 }, expected: [3, 2] },
  {
    filter: { branch: 'dev', platform: 'ios', status: 'pending', prNumber: 7 },
    expected: [2],
  },
  { filter: { branch: 'main', prNumber: 7 }, expected: [] },
];

async function filteredPages(harness: BuildHarness): Promise<void> {
  const { repository } = harness;
  const projectId = await seed(harness, 'bl-pages', mixed);
  await seed(harness, 'bl-pages-other', [{ branch: 'dev' }]);

  const first = await repository.listForProject(projectId, { limit: 2, branch: 'dev' });
  const cursor = first.nextCursor ?? undefined;
  const second = await repository.listForProject(projectId, { limit: 2, branch: 'dev', cursor });

  expect([numbers(first.builds), numbers(second.builds)]).toEqual([[4, 3], [2]]);
  expect(second.nextCursor).toBeNull();
}

async function newestOfTheBranch(harness: BuildHarness): Promise<void> {
  const { repository } = harness;
  const projectId = await seed(harness, 'bl-newest', [
    { branch: 'dev', status: 'passed' },
    { branch: 'dev', status: 'denied', prNumber: 7 },
    { branch: 'dev', status: 'in_progress' },
    { branch: 'dev', status: 'failed', abandonedAt: '2026-01-01T00:00:00.000Z' },
    { branch: 'dev', status: 'passed', platform: 'web' },
    { branch: 'dev', status: 'pending', target: 'dark', prNumber: 7 },
    { branch: 'dev', status: 'failed', platform: 'web' },
    { branch: 'main', status: 'passed' },
  ]);
  await seed(harness, 'bl-newest-other', [{ branch: 'dev', status: 'passed' }]);
  const newest = async (branch: string, pullRequests: boolean) =>
    numbers(await repository.listNewestCompletedOnBranch(projectId, branch, { pullRequests }));

  expect(await newest('dev', true)).toEqual([7, 6, 2]);
  expect(await newest('dev', false)).toEqual([7, 1]);
  expect(await newest('none', true)).toEqual([]);
}

async function newestOnLine(harness: BuildHarness): Promise<void> {
  const { repository } = harness;
  const [old, now] = ['a'.repeat(40), 'b'.repeat(40)];
  const pr = { branch: 'dev', prNumber: 7, sha: now } as const;
  const projectId = await seed(harness, 'bl-line', [
    { ...pr, status: 'pending', device: 'iPad' },
    { ...pr, status: 'pending' },
    { ...pr, status: 'accepted' },
    { ...pr, status: 'in_progress' },
    { ...pr, status: 'passed', platform: 'web', sha: old },
    { ...pr, status: 'failed', target: 'dark', abandonedAt: '2026-01-01T00:00:00.000Z' },
    { ...pr, status: 'passed', partial: true },
    { ...pr, status: 'passed', branch: 'renamed', target: 'large', sha: old, device: 'iPad' },
    { ...pr, status: 'passed', target: 'large' },
    { ...pr, prNumber: 8, status: 'passed' },
    { branch: 'dev', status: 'passed', sha: now },
  ]);
  await seed(harness, 'bl-line-other', [{ ...pr, status: 'passed' }]);
  const newest = async (line: NewsLine) =>
    numbers(await repository.listNewestOnLine(projectId, line));

  expect(await newest({ prNumber: 7 })).toEqual([9, 6, 5, 3, 1]);
  expect(await newest({ branch: 'dev' })).toEqual([11]);
  expect(await newest({ prNumber: 9 })).toEqual([]);
}

async function siblings(harness: BuildHarness): Promise<void> {
  const { repository } = harness;
  const [old, now] = ['a'.repeat(40), 'b'.repeat(40)];
  const projectId = await seed(harness, 'bl-siblings', [
    { sha: now, status: 'pending' },
    { sha: now, status: 'pending', target: 'ipad' },
    { sha: now, status: 'in_progress', target: 'ipad' },
    { sha: now, status: 'passed', platform: 'web' },
    { sha: now, status: 'failed', target: 'dark', abandonedAt: '2026-01-01T00:00:00.000Z' },
    { sha: old, status: 'passed', platform: 'android' },
    { sha: now, status: 'passed' },
  ]);
  const otherId = await seed(harness, 'bl-siblings-other', [{ sha: now, platform: 'android' }]);
  const of = async (project: string, number: number) => {
    const build = await repository.findById(project, `${project}-${String(number)}`);
    if (build === null) throw new Error(`no build ${String(number)}`);
    return numbers(await repository.listSiblings(build));
  };

  // By platform and target, so that a link stays where it is while the builds come in.
  expect(await of(projectId, 1)).toEqual([5, 3, 4]);
  expect(await of(projectId, 2)).toEqual([7, 5, 4]);
  expect(await of(projectId, 6)).toEqual([]);
  expect(await of(otherId, 1)).toEqual([]);
}

async function buildsOfTheBranch(harness: BuildHarness): Promise<void> {
  const { repository } = harness;
  const projectId = await seed(harness, 'bl-completed', [
    { branch: 'dev', status: 'passed' },
    { branch: 'dev', status: 'denied', prNumber: 7 },
    { branch: 'dev', status: 'in_progress' },
    { branch: 'dev', status: 'failed', abandonedAt: '2026-01-01T00:00:00.000Z' },
    { branch: 'dev', status: 'passed', platform: 'web' },
    { branch: 'dev', status: 'pending', target: 'dark' },
    { branch: 'dev', status: 'failed' },
    { branch: 'main', status: 'passed' },
  ]);
  await seed(harness, 'bl-completed-other', [{ branch: 'dev', status: 'passed' }]);
  const dev = { branch: 'dev', platform: 'ios', target: '' } as const;
  const list = async (scope: BranchScope, options: { pullRequests: boolean; limit: number }) =>
    numbers(await repository.listCompletedOnBranch(projectId, scope, options));

  expect(await list(dev, { pullRequests: true, limit: 9 })).toEqual([7, 2, 1]);
  expect(await list(dev, { pullRequests: false, limit: 9 })).toEqual([7, 1]);
  expect(await list(dev, { pullRequests: true, limit: 2 })).toEqual([7, 2]);
  expect(await list({ ...dev, target: 'dark' }, { pullRequests: true, limit: 9 })).toEqual([6]);
}

async function branchesInOrder(harness: BuildHarness): Promise<void> {
  const { repository } = harness;
  const branches = ['main', 'dev', 'fix', 'main', 'Dev'];
  const projectId = await seed(
    harness,
    'bl-branches',
    branches.map((branch) => ({ branch })),
  );
  await seed(harness, 'bl-branches-other', [{ branch: 'theirs' }]);

  expect(await repository.listRecentBranches(projectId)).toEqual(['Dev', 'main', 'fix', 'dev']);
  expect(await repository.listRecentBranches('project-none')).toEqual([]);
}

async function branchesCapped(harness: BuildHarness): Promise<void> {
  const { repository } = harness;
  const projectId = await seed(harness, 'bl-cap', [{ branch: 'oldest' }]);
  const older = Array.from({ length: 48 }, (_, index) => ({ branch: `old-${String(index)}` }));
  const create = (build: Partial<NewBuild>, id: string) =>
    repository.create(newBuild(`${projectId}-${id}`, projectId, build));
  for (const build of older) await create(build, build.branch);
  await create({ branch: 'fiftieth' }, 'fiftieth');

  const all = await repository.listRecentBranches(projectId);
  expect([all.length, all.at(0), all.at(-1)]).toEqual([50, 'fiftieth', 'oldest']);

  await create({ branch: 'one-more' }, 'one-more');
  const capped = await repository.listRecentBranches(projectId);
  expect([capped.length, capped.at(0), capped.at(-1)]).toEqual([50, 'one-more', 'old-0']);
}

async function branchesOfNewestBuilds(harness: BuildHarness): Promise<void> {
  const { repository } = harness;
  const projectId = await seed(harness, 'bl-window', [{ branch: 'forgotten' }]);
  const create = (index: number) =>
    repository.create(newBuild(`${projectId}-w${String(index)}`, projectId, { branch: 'main' }));
  await Promise.all(Array.from({ length: 499 }, (_, index) => create(index)));
  expect(await repository.listRecentBranches(projectId)).toEqual(['main', 'forgotten']);

  await create(499);
  expect(await repository.listRecentBranches(projectId)).toEqual(['main']);
}

/** The lists of builds and branches, run against every implementation of the builds port. */
export function describeBuildLists(name: string, harness: Harness): void {
  describe(`${name} lists of builds`, () => {
    it.each(filters.map((row, index) => ({ ...row, index })))(
      'filters by $filter',
      async ({ filter, expected, index }) => {
        const built = harness();
        const projectId = await seed(built, `bl-filter-${String(index)}`, mixed);
        const page = await built.repository.listForProject(projectId, { limit: 9, ...filter });
        expect(numbers(page.builds)).toEqual(expected);
      },
    );
    it('pages through the builds that match, and no others', () => filteredPages(harness()));
    it('lists the newest build with results of each platform and target of a branch', () =>
      newestOfTheBranch(harness()));
    it('lists the devices of the last whole build of each platform and target of a pull request', () =>
      newestOnLine(harness()));
    it('lists what the commit of a build has on other platforms and targets', () =>
      siblings(harness()));
    it('lists the newest builds with results of one platform and target of a branch', () =>
      buildsOfTheBranch(harness()));
  });

  describe(`${name} listRecentBranches`, () => {
    it('lists each branch once, the one built last first', () => branchesInOrder(harness()));
    it('lists 50 at most', () => branchesCapped(harness()));
    it('looks at the newest 500 builds', () => branchesOfNewestBuilds(harness()));
  });
}
