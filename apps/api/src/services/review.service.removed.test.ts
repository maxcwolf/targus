import { removedImageHash, tallySnapshots } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { imageHash, newBuild, newProject, snapshotRecord } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { signInReviewer } from '../../test/support/in-memory-auth.ts';
import { completion, createTestDeps } from '../../test/support/in-memory.ts';
import type { SnapshotRecord } from '../ports/build-repository.ts';
import { approveAll, reviewSnapshot } from './review.service.ts';

// Reviews of what is not a plain change: a removal that waits to be confirmed, and a change against
// a baseline that is not on the default branch (ADR 0056).

/** A completed build of a pull request with `snapshots`, compared with `baseline`. */
async function setup(
  snapshots: readonly Partial<SnapshotRecord>[],
  baseline: { readonly branch: string; readonly prNumber: number | null },
) {
  const deps = createTestDeps({ github: createRecordingGitHub(['octocat']) });
  const project = await deps.projects.create(newProject('gone', { installationId: 42 }));
  await deps.builds.create(newBuild('b0', project.id, baseline));
  const before = snapshots.map(({ baselineHash = null }, i) =>
    snapshotRecord(`b0-${String(i)}`, 'b0', {
      storyId: `story-s${String(i)}`,
      state: 'unchanged',
      review: 'approved',
      imageHash: baselineHash,
      baselineHash,
    }),
  );
  await deps.builds.completeWithResults('b0', before, {
    ...completion('passed', deps.clock.now()),
    tally: tallySnapshots(before),
  });
  const pr = { branch: 'feature', prNumber: 7, baselineBuildId: 'b0' };
  await deps.builds.create(newBuild('b1', project.id, pr));
  const stored = snapshots.map((snapshot, i) => snapshotRecord(`s${String(i)}`, 'b1', snapshot));
  await deps.builds.completeWithResults('b1', stored, {
    ...completion('pending', deps.clock.now()),
    tally: tallySnapshots(stored),
  });
  return { deps, reviewer: await signInReviewer(deps, 'octocat') };
}

const main = { branch: 'main', prNumber: null };
const removed = { state: 'removed', imageHash: null, baselineHash: imageHash('1') } as const;

describe('a removal that waits to be confirmed', () => {
  it('is approved as the change from its image to none, and can be denied again', async () => {
    const { deps, reviewer } = await setup([removed, removed], main);

    const approved = await reviewSnapshot(deps, reviewer, 's0', 'approve');

    expect(approved).toMatchObject({
      snapshot: { state: 'removed', review: 'approved', reviewedBy: 'octocat' },
      summary: { status: 'pending', pendingCount: 1 },
    });
    expect(deps.approvals.all).toMatchObject([
      { storyId: 'story-s0', fromHash: imageHash('1'), toHash: removedImageHash },
    ]);

    const denied = await reviewSnapshot(deps, reviewer, 's0', 'deny');

    expect(denied.summary).toMatchObject({ status: 'denied', deniedCount: 1 });
    expect(deps.approvals.all).toEqual([]);
  });

  it('is approved with everything else, unlike one that needed no review', async () => {
    const { deps, reviewer } = await setup([removed, { ...removed, review: 'approved' }], main);

    expect(await approveAll(deps, reviewer, 'b1')).toMatchObject({
      approvedCount: 1,
      summary: { status: 'accepted', conclusion: 'success' },
    });
    await expect(reviewSnapshot(deps, reviewer, 's1', 'deny')).rejects.toMatchObject({
      code: 'conflict',
    });
  });
});

describe('a change against the last build of the same pull request', () => {
  const changed = {
    state: 'changed',
    imageHash: imageHash('2'),
    baselineHash: imageHash('1'),
  } as const;
  const pairs = (deps: Awaited<ReturnType<typeof setup>>['deps']) =>
    deps.approvals.all.map(({ fromHash, toHash }) => [fromHash, toHash]);

  it('is approved as a new story too, which it will be on the default branch', async () => {
    const baseline = { branch: 'feature', prNumber: 7 };
    const { deps, reviewer } = await setup([changed], baseline);

    await reviewSnapshot(deps, reviewer, 's0', 'approve');
    expect(pairs(deps)).toEqual([
      [imageHash('1'), imageHash('2')],
      [null, imageHash('2')],
    ]);

    await reviewSnapshot(deps, reviewer, 's0', 'deny');
    expect(pairs(deps)).toEqual([]);
  });

  it('is only a change when the baseline is a build of the default branch', async () => {
    const { deps, reviewer } = await setup([changed], main);

    await reviewSnapshot(deps, reviewer, 's0', 'approve');

    expect(pairs(deps)).toEqual([[imageHash('1'), imageHash('2')]]);
  });
});
