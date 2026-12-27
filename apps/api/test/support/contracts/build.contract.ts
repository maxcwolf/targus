import { emptyTally } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { isForeignKeyViolation } from '../d1-semantics.ts';
import { newBuild } from '../fixtures.ts';
import { completedAt, openBuild, type BuildHarness } from './build-harness.ts';

// Creating and reading builds. The baseline lookups, results, reviews and paging have suites of
// their own (build-baseline, build-results, build-review, build-paging).

type Harness = () => BuildHarness;

const tally = {
  counts: {
    unchanged: 1,
    changed: 2,
    new: 3,
    removed: 4,
    unstable: 5,
    error: 6,
    skipped: 9,
    quarantined: 10,
  },
  pendingCount: 7,
  deniedCount: 8,
  removalsToConfirm: 9,
};

async function numbersPerProject({ repository, seedProject }: BuildHarness): Promise<void> {
  const projectA = await seedProject('bc-num-a');
  const projectB = await seedProject('bc-num-b');

  const first = await repository.create(newBuild('bc-a1', projectA));
  const second = await repository.create(
    newBuild('bc-a2', projectA, { prNumber: 12, appearance: 'dark' }),
    tally,
  );
  const other = await repository.create(
    newBuild('bc-b1', projectB, {
      appearance: null,
      platform: 'web',
      pixelRatio: 1.5,
      notMeasured: 'why',
    }),
  );

  expect([first.number, second.number, other.number]).toEqual([1, 2, 1]);
  expect(first).toEqual({
    ...newBuild('bc-a1', projectA),
    number: 1,
    checkDueAt: null,
    tally: emptyTally,
    storiesHash: null,
    modulesHash: null,
    unaffectedCount: 0,
  });
  expect(second.tally).toEqual(tally);
  expect([first.appearance, second.appearance, other.appearance]).toEqual(['light', 'dark', null]);
  expect([first.platform, first.pixelRatio, other.platform, other.pixelRatio]).toEqual([
    'ios',
    null,
    'web',
    1.5,
  ]);
  expect([first.notMeasured, other.notMeasured]).toEqual([null, 'why']);
  expect(await repository.findById(projectA, 'bc-a2')).toEqual(second);
  expect(await repository.findById(projectB, 'bc-a2')).toBeNull();
  expect(await repository.findAnyById('bc-a2')).toEqual(second);
  expect(await repository.findAnyById('bc-none')).toBeNull();
}

async function namesItsDocuments({ repository, seedProject }: BuildHarness): Promise<void> {
  const projectId = await seedProject('bc-stories');
  await repository.create(newBuild('bc-stories', projectId));
  await repository.create(newBuild('bc-stories-2', projectId));

  await repository.setStoriesHash('bc-stories', 'first');
  await repository.setStoriesHash('bc-stories', 'second');
  await repository.setModulesHash('bc-stories', 'modules');

  expect(await repository.findAnyById('bc-stories')).toMatchObject({
    storiesHash: 'second',
    modulesHash: 'modules',
  });
  expect(await repository.findAnyById('bc-stories-2')).toMatchObject({
    storiesHash: null,
    modulesHash: null,
  });
}

async function storesRunDetails({ repository, seedProject }: BuildHarness): Promise<void> {
  const projectId = await seedProject('bc-details');
  const details = {
    target: 'dark',
    runtime: 'iOS 26.0',
    ciUrl: 'https://ci.example.com/jobs/12',
    cliVersion: '0.4.0',
    partial: true,
    firstBuild: true,
    abandonedAt: '2026-01-01T02:00:00.000Z',
    prunedAt: '2026-05-01T02:00:00.000Z',
  };

  const created = await repository.create(newBuild('bc-details', projectId, details));

  expect(created).toMatchObject(details);
  expect(await repository.findById(projectId, 'bc-details')).toEqual(created);
}

async function rejectsTakenId(harness: BuildHarness): Promise<void> {
  const { repository } = harness;
  const { projectId, buildId } = await openBuild(harness, 'bc-taken');
  const stored = await repository.findById(projectId, buildId);

  await expect(
    repository.create(newBuild(buildId, projectId, { branch: 'other' })),
  ).rejects.toThrow();

  expect(await repository.findById(projectId, buildId)).toEqual(stored);
  expect((await repository.create(newBuild('bc-taken-2', projectId))).number).toBe(2);
}

async function rejectsMissingProject({ repository, seedProject }: BuildHarness): Promise<void> {
  await expect(repository.create(newBuild('bc-orphan', 'project-bc-none'))).rejects.toSatisfy(
    isForeignKeyViolation,
  );

  // Nothing was stored: the id is free for a build of a real project, which is its first.
  expect(await repository.findAnyById('bc-orphan')).toBeNull();
  const projectId = await seedProject('bc-orphan');
  expect((await repository.create(newBuild('bc-orphan', projectId))).number).toBe(1);
}

async function oneBuildPerKey({ repository, seedProject }: BuildHarness): Promise<void> {
  const projectA = await seedProject('bc-key-a');
  const projectB = await seedProject('bc-key-b');
  const keyed = (id: string, projectId: string, idempotencyKey: string | null = 'run-1') => ({
    ...newBuild(id, projectId),
    idempotencyKey,
  });

  const first = await repository.create(keyed('bc-key-1', projectA));
  const replays = await Promise.all([
    repository.create({ ...keyed('bc-key-2', projectA), branch: 'other' }, tally),
    repository.create(keyed('bc-key-3', projectA)),
    repository.create(keyed('bc-key-1', projectA)),
  ]);
  const other = await repository.create(keyed('bc-key-4', projectB));
  const unkeyed = [
    await repository.create(keyed('bc-key-5', projectA, null)),
    await repository.create(newBuild('bc-key-6', projectA)),
    await repository.create(keyed('bc-key-7', projectA, 'run-2')),
  ];

  expect(replays).toEqual([first, first, first]);
  expect(await repository.findById(projectA, 'bc-key-2')).toBeNull();
  expect(await repository.findById(projectA, 'bc-key-3')).toBeNull();
  expect([other.id, other.number]).toEqual(['bc-key-4', 1]);
  expect(unkeyed.map((build) => build.number)).toEqual([2, 3, 4]);
  await expect(repository.create(keyed('bc-key-1', projectA, 'run-3'))).rejects.toThrow();
}

async function storesCompletionAndCheckRun(harness: BuildHarness): Promise<void> {
  const { repository } = harness;
  const { projectId, buildId } = await openBuild(harness, 'bc-status');

  expect(
    await repository.completeWithResults(buildId, [], {
      status: 'denied',
      tally,
      completedAt,
      resultsDigest: 'digest',
      partial: true,
      unaffectedCount: 4,
      firstBuild: false,
      checkDueAt: null,
    }),
  ).toBe(true);
  await repository.setCheckRunId(buildId, 55);
  await repository.setCheckRunId('bc-none', 56);

  expect(await repository.findById(projectId, buildId)).toMatchObject({
    status: 'denied',
    completedAt: completedAt.toISOString(),
    checkRunId: 55,
    partial: true,
    unaffectedCount: 4,
    firstBuild: false,
    tally,
  });
  expect(await repository.findAnyById('bc-none')).toBeNull();
}

async function claimsCheckRunCreation(harness: BuildHarness): Promise<void> {
  const { repository } = harness;
  const { projectId, buildId } = await openBuild(harness, 'bc-claim');
  const at = (ms: number) => new Date(Date.UTC(2026, 0, 1) + ms);
  const staleBefore = at(-60_000);

  expect(await repository.claimCheckRun(buildId, at(0), staleBefore)).toBe(true);
  expect(await repository.claimCheckRun(buildId, at(1), staleBefore)).toBe(false);
  expect(await repository.findById(projectId, buildId)).toMatchObject({ checkRunId: null });
  // Another request's release leaves the claim alone; the claimer's own frees it.
  await repository.releaseCheckRunClaim(buildId, at(1));
  expect(await repository.claimCheckRun(buildId, at(2), staleBefore)).toBe(false);
  await repository.releaseCheckRunClaim(buildId, at(0));
  expect(await repository.claimCheckRun(buildId, at(3), staleBefore)).toBe(true);
  // A claim older than `staleBefore` is taken over.
  expect(await repository.claimCheckRun(buildId, at(120_000), at(60_000))).toBe(true);

  await repository.setCheckRunId(buildId, 57);
  expect(await repository.claimCheckRun(buildId, at(200_000), at(300_000))).toBe(false);
  expect(await repository.findById(projectId, buildId)).toMatchObject({ checkRunId: 57 });
  expect(await repository.claimCheckRun('bc-none', at(0), staleBefore)).toBe(false);
}

/** Creating and reading the builds of a builds repository. */
export function describeBuildContract(name: string, harness: Harness): void {
  describe(`${name} builds`, () => {
    it('numbers builds per project and reads them back scoped by project', () =>
      numbersPerProject(harness()));
    it('stores what the build was captured on and by, and how it ended', () =>
      storesRunDetails(harness()));
    it('names the documents of a build, replacing the ones it had', () =>
      namesItsDocuments(harness()));
    it('rejects a build whose id is taken, keeping the first and its number', () =>
      rejectsTakenId(harness()));
    it('rejects a build of a project that does not exist, storing nothing', () =>
      rejectsMissingProject(harness()));
    it('opens one build per idempotency key and project, returning it to every replay', () =>
      oneBuildPerKey(harness()));
    it('stores the completion, its tally and the check run id', () =>
      storesCompletionAndCheckRun(harness()));
    it('lets one request at a time claim creating the check run', () =>
      claimsCheckRunCreation(harness()));
  });
}
