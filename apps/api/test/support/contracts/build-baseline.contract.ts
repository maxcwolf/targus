import {
  baselineResolutionCases,
  baselineShaOrder,
  type BuildScope,
  type NewBuild,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import type { BuildLine } from '../../../src/ports/build-repository.ts';
import { newBuild, sha } from '../fixtures.ts';
import { completionOf, inMemoryBuildHarness, type BuildHarness } from './build-harness.ts';

// The lookups that say what a build is compared with and what a commit's check shows (ADR 0056).

type Harness = () => BuildHarness;

const ios: BuildScope = { platform: 'ios', target: '' };
const main: BuildLine = { branch: 'main', prNumber: null };

/** Store builds of `projectId`, oldest first, each with an id of its own. */
async function store(
  { repository }: BuildHarness,
  projectId: string,
  builds: Readonly<Record<string, Partial<NewBuild>>>,
): Promise<void> {
  for (const [id, overrides] of Object.entries(builds)) {
    await repository.create(newBuild(`${projectId}-${id}`, projectId, overrides));
  }
}

/** One table row: the builds of a line in order, and which of them is its latest baseline. */
interface LineCase {
  readonly name: string;
  readonly line?: BuildLine;
  readonly scope?: BuildScope;
  readonly builds: Readonly<Record<string, Partial<NewBuild>>>;
  readonly expected: string | null;
}

const passed = { status: 'passed' } as const;
const [first, second, third] = [sha('1'), sha('2'), sha('3')];

const lineCases: readonly LineCase[] = [
  { name: 'nothing was built', builds: {}, expected: null },
  {
    name: 'the newest that has something accepted',
    builds: {
      a: { ...passed, sha: first },
      b: { status: 'accepted', sha: second },
      c: { status: 'pending', sha: third },
      d: { status: 'in_progress', sha: sha('4') },
    },
    expected: 'b',
  },
  {
    name: 'not a build of another branch, pull request, platform or target',
    builds: {
      a: { ...passed, sha: first },
      dev: { ...passed, sha: second, branch: 'dev' },
      // A fork may name its branch as the default branch is named.
      fork: { ...passed, sha: second, prNumber: 9 },
      web: { ...passed, sha: second, platform: 'web' },
      dark: { ...passed, sha: second, target: 'dark' },
    },
    expected: 'a',
  },
  {
    name: 'the builds of the pull request, for its line',
    line: { branch: 'dev', prNumber: 7 },
    builds: {
      own: { ...passed, sha: first, branch: 'dev', prNumber: 7 },
      other: { ...passed, sha: second, branch: 'dev', prNumber: 8 },
      branch: { ...passed, sha: third, branch: 'dev' },
    },
    expected: 'own',
  },
  {
    name: 'the target asked for',
    scope: { platform: 'ios', target: 'dark' },
    builds: {
      dark: { ...passed, sha: first, target: 'dark' },
      light: { ...passed, sha: second },
    },
    expected: 'dark',
  },
  {
    name: 'not an old commit that was built again',
    builds: {
      a: { ...passed, sha: first },
      b: { ...passed, sha: second },
      again: { ...passed, sha: first },
    },
    expected: 'b',
  },
  {
    name: 'an old commit built again when no later one has a baseline',
    builds: {
      a: { ...passed, sha: first },
      b: { status: 'failed', sha: second },
      again: { ...passed, sha: first },
    },
    expected: 'again',
  },
  {
    name: 'the last run of the latest commit',
    builds: { a: { ...passed, sha: first }, b: { ...passed, sha: first } },
    expected: 'b',
  },
  {
    name: 'a whole build of the latest commit before a later partial one',
    builds: { whole: { ...passed, sha: first }, some: { ...passed, sha: first, partial: true } },
    expected: 'whole',
  },
  {
    name: 'a partial build of the latest commit when that is all it has',
    builds: { whole: { ...passed, sha: first }, some: { ...passed, sha: second, partial: true } },
    expected: 'some',
  },
  {
    name: 'not a build the server gave up on',
    builds: {
      a: { ...passed, sha: first },
      gone: { status: 'failed', sha: second, abandonedAt: '2026-01-01T00:00:00.000Z' },
    },
    expected: 'a',
  },
];

async function latestOnLine(harness: BuildHarness, testCase: LineCase, key: string): Promise<void> {
  const { builds, line = main, scope = ios, expected } = testCase;
  const projectId = await harness.seedProject(key);
  await store(harness, projectId, builds);

  const found = await harness.repository.findLatestBaselineOnLine(projectId, scope, line);

  expect(found?.id ?? null).toBe(expected === null ? null : `${projectId}-${expected}`);
}

/**
 * The two SQL queries walk the builds from the newest, where the double sorts the commits. This
 * holds them to the same answer after each build of a long history that repeats its commits.
 */
async function agreesWithTheDouble(harness: BuildHarness): Promise<void> {
  const double = inMemoryBuildHarness();
  const projectId = await harness.seedProject('bb-long');
  await double.seedProject('bb-long');
  const commits = Array.from('1231142335144225613462155663');
  const outcomes = ['passed', 'failed', 'pending', 'accepted', 'passed'] as const;

  for (const [index, digit] of commits.entries()) {
    const status = outcomes[(index * 3 + Number(digit)) % outcomes.length] ?? 'passed';
    const createdAt = new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString();
    const partial = index % 4 === 3;
    const build = { [`${index}`]: { sha: sha(digit), status, partial, createdAt } };
    await store(harness, projectId, build);
    await store(double, projectId, build);

    const found = await harness.repository.findLatestBaselineOnLine(projectId, ios, main);
    const expected = await double.repository.findLatestBaselineOnLine(projectId, ios, main);
    expect([index, found?.id]).toEqual([index, expected?.id]);
  }
}

async function newestOfEachDevice(harness: BuildHarness): Promise<void> {
  const projectId = await harness.seedProject('bb-new-a');
  const otherId = await harness.seedProject('bb-new-b');
  const again = { sha: sha('7') };
  await store(harness, projectId, {
    1: { ...again, status: 'accepted' },
    2: { ...again, status: 'denied', device: 'iPhone 16e' },
    3: { ...again, status: 'pending' },
    4: { ...again, status: 'in_progress' },
    5: { sha: sha('8'), status: 'passed' },
    6: { ...again, status: 'failed', platform: 'web' },
    7: { ...again, status: 'passed', target: 'dark' },
    8: { ...again, status: 'passed', appearance: 'dark' },
    9: { ...again, status: 'in_progress', device: 'iPhone 16e' },
  });
  await store(harness, otherId, { 1: { ...again, status: 'passed' } });
  const newest = async (projectOf: string, scope: BuildScope, onSha: string) => {
    const found = await harness.repository.listNewestForSha(projectOf, scope, onSha);
    return found.map((build) => build.number);
  };

  // Those that are capturing, 9 and 4, do not replace anything yet.
  expect(await newest(projectId, ios, again.sha)).toEqual([9, 8, 4, 3, 2]);
  expect(await newest(projectId, { platform: 'web', target: '' }, again.sha)).toEqual([6]);
  expect(await newest(projectId, { platform: 'ios', target: 'dark' }, again.sha)).toEqual([7]);
  expect(await newest(projectId, ios, sha('8'))).toEqual([5]);
  expect(await newest(projectId, { platform: 'android', target: '' }, again.sha)).toEqual([]);
  expect(await newest(projectId, ios, sha('6'))).toEqual([]);
}

/** Builds with results of one commit, by when they got them, in minutes. */
async function partialOfCommit(harness: BuildHarness): Promise<void> {
  const projectId = await harness.seedProject('bb-partial');
  const { repository } = harness;
  const finished = async (number: number, minutes: number, partial: boolean, device: string) => {
    const id = `${projectId}-${String(number)}`;
    await repository.create(newBuild(id, projectId, { sha: sha('7'), device }));
    const completedAt = new Date(Date.UTC(2026, 0, 1, 0, minutes));
    await repository.completeWithResults(id, [], { ...completionOf([]), completedAt, partial });
  };
  await finished(1, 10, false, 'iPhone 17');
  await finished(2, 20, true, 'iPhone 17');
  // Of the iPad, the whole build got its results after the partial one.
  await finished(3, 40, false, 'iPad');
  await finished(4, 30, true, 'iPad');

  const found = await repository.listNewestForSha(projectId, ios, sha('7'));
  expect(found.map(({ number }) => number)).toEqual([4, 3, 2]);
  const newer = async (number: number) => {
    const build = await repository.findAnyById(`${projectId}-${String(number)}`);
    return build && (await repository.findNewerOnLine(build))?.number;
  };
  expect([await newer(1), await newer(3)]).toEqual([2, undefined]);
}

async function scopesOnBranch(harness: BuildHarness): Promise<void> {
  const projectId = await harness.seedProject('bb-scope-a');
  const otherId = await harness.seedProject('bb-scope-b');
  await store(harness, projectId, {
    1: { status: 'passed', platform: 'web' },
    2: { status: 'accepted' },
    3: { status: 'passed', platform: 'web' },
    4: { status: 'passed', target: 'dark' },
    5: { status: 'pending', platform: 'android' },
    6: { status: 'passed', platform: 'android', branch: 'dev' },
    7: { status: 'passed', platform: 'android', prNumber: 9 },
  });
  await store(harness, otherId, { 1: { status: 'passed', platform: 'android' } });
  const scopes = async (projectOf: string, branch: string) => {
    const found = await harness.repository.listBaselineScopesOnBranch(projectOf, branch);
    return found.map(({ platform, target }) => `${platform}/${target}`).sort();
  };

  expect(await scopes(projectId, 'main')).toEqual(['ios/', 'ios/dark', 'web/']);
  expect(await scopes(projectId, 'dev')).toEqual(['android/']);
  expect(await scopes(projectId, 'none')).toEqual([]);
}

async function longShaOrder(harness: BuildHarness): Promise<void> {
  const projectId = await harness.seedProject('bb-long-order');
  const ancestors = Array.from({ length: 2000 }, (_, index) =>
    index.toString(16).padStart(40, '0'),
  );
  await store(harness, projectId, { last: { sha: ancestors.at(-1) ?? '', status: 'passed' } });

  const shas = baselineShaOrder(sha('e'), ancestors);
  const found = await harness.repository.findBaselineForShas(projectId, ios, shas);

  expect(found?.id).toBe(`${projectId}-last`);
}

async function scopedByProject(harness: BuildHarness): Promise<void> {
  const projectId = await harness.seedProject('bb-scoped-a');
  const otherId = await harness.seedProject('bb-scoped-b');
  await store(harness, otherId, { 1: { sha: sha('a'), status: 'passed' } });
  const { repository } = harness;

  expect(await repository.findBaselineForShas(projectId, ios, [sha('a')])).toBeNull();
  expect(await repository.findBaselineForShas(otherId, ios, [])).toBeNull();
}

type ResolutionCase = (typeof baselineResolutionCases)[number] & { readonly index: number };

/** One of core's `baselineResolutionCases`, run through the repository. */
async function resolvesLikeCore(harness: BuildHarness, testCase: ResolutionCase): Promise<void> {
  const { platform, target = '', mergeBaseSha, ancestors, candidates, expectedBuildId } = testCase;
  const { repository } = harness;
  const projectId = await harness.seedProject(`bb-case-${testCase.index}`);
  const idOf = (id: string) => `${projectId}-${id}`;
  // A build names the one it was compared with, which has to exist.
  await store(harness, projectId, { earlier: { sha: sha('0') } });
  for (const { id, tally, baselineBuildId, ...fields } of candidates) {
    const baseline = baselineBuildId === null ? null : idOf(baselineBuildId);
    await repository.create(
      newBuild(idOf(id), projectId, { ...fields, baselineBuildId: baseline }),
      tally,
    );
  }

  const shas = baselineShaOrder(mergeBaseSha, ancestors);
  const found = await repository.findBaselineForShas(projectId, { platform, target }, shas);

  expect(found?.id ?? null).toBe(expectedBuildId === null ? null : idOf(expectedBuildId));
}

/** What a builds repository says is a baseline, and what a commit's check shows. */
export function describeBuildBaselineContract(name: string, harness: Harness): void {
  describe(`${name} findBaselineForShas`, () => {
    const cases = baselineResolutionCases.map((testCase, index) => ({ ...testCase, index }));
    it.each(cases)('agrees with resolveBaseline: $name', (testCase) =>
      resolvesLikeCore(harness(), testCase),
    );
    it('handles all the 2,000 commits the CLI names', () => longShaOrder(harness()));
    it('ignores builds of other projects and an empty order', () => scopedByProject(harness()));
  });

  describe(`${name} findLatestBaselineOnLine`, () => {
    it.each(lineCases.map((testCase, index) => ({ ...testCase, index })))(
      'finds $name',
      ({ index, ...testCase }) => latestOnLine(harness(), testCase, `bb-line-${index}`),
    );
    it('agrees with the double after every build of a long history', () =>
      agreesWithTheDouble(harness()));
  });

  describe(`${name} builds of a commit or a branch`, () => {
    it('lists the newest build of each device and appearance of a commit', () =>
      newestOfEachDevice(harness()));
    it('keeps a whole build beside a partial one that got its results before it', () =>
      partialOfCommit(harness()));
    it('lists the platforms and targets that have a baseline on a branch', () =>
      scopesOnBranch(harness()));
  });
}
