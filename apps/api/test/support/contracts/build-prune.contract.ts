import type { NewBuild, SnapshotTally } from '@targus/core';
import { describe, expect, it } from 'vitest';

import {
  keptDefaultBranchCommits,
  type SnapshotRecord,
} from '../../../src/ports/build-repository.ts';
import { imageHash, newBuild, snapshotRecord, tallyOf } from '../fixtures.ts';
import type { BuildHarness } from './build-harness.ts';

// `prune` deletes what nobody can get back, so most of this is about what it must leave alone. It
// looks at every project: these builds are older than any other suite's.

type Harness = () => BuildHarness;

const day = 24 * 3_600_000;
const start = Date.UTC(1999, 0, 1);
/** Builds are a day apart, so those before this are old. */
const cutoffDay = 50;
const createdBefore = new Date(start + cutoffDay * day);
const at = new Date(start + 200 * day);

interface Stored extends Partial<Omit<NewBuild, 'sha'>> {
  /** The day it was built, and its commit unless `commit` names an earlier day's. */
  readonly day: number;
  readonly commit?: number;
  readonly tally?: SnapshotTally;
}

const commitSha = (number: number) => number.toString(16).padStart(40, '0');
const unchanged = tallyOf({ unchanged: 10 });
const feature = { branch: 'feature', prNumber: 3 } as const;

/** Stores passed builds of one project, named by their keys, and answers which are pruned. */
async function prunedOf(
  { repository, seedProject }: BuildHarness,
  key: string,
  builds: Readonly<Record<string, Stored>>,
  maxSnapshots = 1_000_000,
): Promise<string[]> {
  const projectId = await seedProject(key);
  const idOf = (name: string) => `${key}-${name}`;
  for (const [name, { day: onDay, commit = onDay, tally, ...fields }] of Object.entries(builds)) {
    const { baselineBuildId } = fields;
    const build = newBuild(idOf(name), projectId, {
      status: 'passed',
      ...fields,
      sha: commitSha(commit),
      createdAt: new Date(start + onDay * day).toISOString(),
      ...(baselineBuildId == null ? {} : { baselineBuildId: idOf(baselineBuildId) }),
    });
    await repository.create(build, tally ?? unchanged);
  }
  const answered = await repository.prune({ createdBefore, maxSnapshots }, at);
  const pruned: string[] = [];
  for (const name of Object.keys(builds)) {
    const build = await repository.findAnyById(idOf(name));
    if (build?.prunedAt === at.toISOString()) pruned.push(name);
  }
  expect(answered).toEqual(pruned.map(() => projectId));
  return pruned;
}

const cases: readonly {
  readonly name: string;
  readonly builds: Readonly<Record<string, Stored>>;
  readonly pruned: readonly string[];
}[] = [
  {
    name: 'old builds that a later one of their pull request replaced',
    builds: {
      passed: { ...feature, day: 1 },
      denied: { ...feature, day: 2, status: 'denied' },
      failed: { ...feature, day: 3, status: 'failed' },
      newest: { ...feature, day: 4 },
    },
    pruned: ['passed', 'denied', 'failed'],
  },
  {
    name: 'none that is accepted, waits for a review or never got results',
    builds: {
      accepted: { ...feature, day: 1, status: 'accepted' },
      pending: { ...feature, day: 2, status: 'pending' },
      failed: { ...feature, day: 3, status: 'failed', tally: tallyOf({}, { pendingCount: 1 }) },
      waiting: { ...feature, day: 4, status: 'in_progress' },
      dead: { ...feature, day: 5, status: 'failed', abandonedAt: at.toISOString() },
      newest: { ...feature, day: 6 },
    },
    pruned: [],
  },
  {
    name: 'none that is recent',
    builds: { recent: { ...feature, day: cutoffDay }, newest: { ...feature, day: 60 } },
    pruned: [],
  },
  {
    name: 'the last build of a pull request or branch that was built long ago',
    builds: {
      base: { day: 1, branch: 'main' },
      merged: { ...feature, day: 2, baselineBuildId: 'base' },
      branch: { day: 3, branch: 'feature' },
      accepted: { ...feature, prNumber: 4, day: 4, status: 'accepted' },
      reviewed: { ...feature, prNumber: 5, day: 5 },
      waiting: { ...feature, prNumber: 5, day: 60, status: 'pending' },
    },
    pruned: ['merged', 'branch'],
  },
  {
    name: 'not that build when the default branch has no baseline to take its place',
    builds: {
      broken: { day: 1, branch: 'main', status: 'failed', tally: tallyOf({ error: 9 }) },
      other: { day: 2, branch: 'main', platform: 'web' },
      last: { ...feature, day: 3 },
    },
    pruned: [],
  },
  {
    name: 'not the newest build of a branch, a pull request, a platform or a target',
    builds: {
      branch: { day: 1, branch: 'feature' },
      pull: { ...feature, day: 2 },
      web: { ...feature, day: 3, platform: 'web' },
      dark: { ...feature, day: 4, target: 'dark' },
      other: { ...feature, day: 5, branch: 'other' },
    },
    pruned: [],
  },
  {
    name: 'not the baseline of a branch whose later builds cannot be one',
    builds: {
      older: { ...feature, day: 1 },
      baseline: { ...feature, day: 2 },
      broken: { ...feature, day: 3, status: 'failed', tally: tallyOf({ error: 9 }) },
      newest: { ...feature, day: 4, status: 'pending', tally: tallyOf({}, { pendingCount: 9 }) },
    },
    pruned: ['older'],
  },
  {
    name: 'not the latest commit because an older one was built again',
    builds: {
      first: { ...feature, day: 1 },
      latest: { ...feature, day: 2 },
      again: { ...feature, day: 3, commit: 1 },
    },
    pruned: ['first'],
  },
  {
    name: 'not the baseline of a recent build, while an old build does not hold on to its own',
    builds: {
      needed: { ...feature, day: 1 },
      unneeded: { ...feature, day: 2 },
      old: { ...feature, day: 3, baselineBuildId: 'unneeded' },
      recent: { ...feature, day: 60, baselineBuildId: 'needed' },
    },
    pruned: ['unneeded', 'old'],
  },
];

async function keepsTheDefaultBranchNearby(harness: BuildHarness): Promise<void> {
  const early = Object.fromEntries(
    Array.from({ length: 4 }, (_, index) => [`early-${String(index)}`, { day: index }]),
  );
  // Commits after the cutoff count as well: what matters is how far back a build is.
  const later = Object.fromEntries(
    Array.from({ length: keptDefaultBranchCommits - 2 }, (_, index) => [
      `later-${String(index)}`,
      { day: 10 + index },
    ]),
  );

  expect(await prunedOf(harness, 'pr-default', { ...early, ...later })).toEqual([
    'early-0',
    'early-1',
  ]);
}

async function stopsAtTheLimit(harness: BuildHarness): Promise<void> {
  const builds = {
    // Longer than the limit by itself, yet it has to go some day.
    large: { ...feature, day: 1, tally: tallyOf({ unchanged: 10, skipped: 90 }) },
    small: { ...feature, day: 2 },
    next: { ...feature, day: 3 },
    newest: { ...feature, day: 4 },
  };

  expect(await prunedOf(harness, 'pr-limit', builds, 20)).toEqual(['large']);
  const { repository } = harness;
  expect(await repository.prune({ createdBefore, maxSnapshots: 20 }, at)).toHaveLength(2);
  expect(await repository.prune({ createdBefore, maxSnapshots: 20 }, at)).toEqual([]);
}

async function keepsWhatHappened(harness: BuildHarness): Promise<void> {
  const { repository, seedProject } = harness;
  const projectId = await seedProject('pr-rows');
  const [id, newestId] = ['pr-rows-old', 'pr-rows-new'];
  const createdAt = new Date(start).toISOString();
  await repository.create(newBuild(id, projectId, { ...feature, createdAt }));
  const newest = { ...feature, createdAt, sha: commitSha(9), status: 'passed' } as const;
  await repository.create(newBuild(newestId, projectId, newest));
  const states = [
    'changed',
    'error',
    'new',
    'removed',
    'skipped',
    'unchanged',
    'unstable',
  ] as const;
  const stored = states.map((state): SnapshotRecord =>
    snapshotRecord(`pr-rows-${state}`, id, { state, baselineHash: imageHash('2') }),
  );
  const tally = tallyOf({ unchanged: 1, skipped: 1, changed: 1 }, { deniedCount: 1 });
  const completion = {
    status: 'denied',
    tally,
    partial: false,
    unaffectedCount: 0,
    firstBuild: false,
    checkDueAt: null,
  } as const;
  await repository.completeWithResults(id, stored, {
    ...completion,
    completedAt: at,
    resultsDigest: 'digest',
  });
  await repository.setStoriesHash(id, imageHash('d'));
  await repository.setModulesHash(id, imageHash('e'));

  expect(await repository.prune({ createdBefore, maxSnapshots: 1000 }, at)).toEqual([projectId]);

  expect((await repository.listSnapshots(id)).map((snapshot) => snapshot.state)).toEqual(
    states.filter((state) => state !== 'unchanged' && state !== 'skipped'),
  );
  expect(await repository.findAnyById(id)).toMatchObject({
    status: 'denied',
    tally,
    storiesHash: null,
    modulesHash: null,
    prunedAt: at.toISOString(),
  });
}

/** `prune` of a builds repository. */
export function describeBuildPruneContract(name: string, harness: Harness): void {
  describe(`${name} prune`, () => {
    it.each(cases.map((testCase, index) => ({ ...testCase, index })))(
      'takes $name',
      async ({ builds, pruned, index }) => {
        expect(await prunedOf(harness(), `pr-${String(index)}`, builds)).toEqual(pruned);
      },
    );
    it('leaves the last 100 commits of the default branch whole', () =>
      keepsTheDefaultBranchNearby(harness()));
    it('stops at the limit, but always takes one build', () => stopsAtTheLimit(harness()));
    it('deletes the unchanged and skipped snapshots, and keeps the history and the counts', () =>
      keepsWhatHappened(harness()));
  });
}
