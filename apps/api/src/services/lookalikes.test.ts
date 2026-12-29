import type { StoryResult } from '@targus/core';
import { describe, expect, it } from 'vitest';

import {
  createBuildRequest,
  imageHash,
  prBuildRequest,
  resultsRequest,
  sha,
  storyResult,
} from '../../test/support/fixtures.ts';
import { markUploaded } from '../../test/support/in-memory-images.ts';
import { changed, reviewableBuild, reviewedProject } from '../../test/support/reviews.ts';
import { createBuild } from './build.service.ts';
import { sendDueChecks } from './check-repair.ts';
import { submitResults } from './results.service.ts';
import { reviewSnapshot } from './review.service.ts';

// A capture that passed as an approved image it looks like, `matchedApprovalHash`, goes with the
// approval of that image, whatever was approved in the baseline's place besides (ADR 0056).

const [baseline, blue, almostBlue, green] = ['1', '2', '3', '4'].map(imageHash) as [
  string,
  string,
  string,
  string,
];

/** Pull requests against a first build whose story `s` is `baseline`. */
async function setup(key: string) {
  const reviewed = await reviewedProject(key);
  const { deps, project } = reviewed;
  const submit = async (buildId: string, result: StoryResult) => {
    await markUploaded(deps.images, project.id, [result]);
    await submitResults(deps, project, buildId, resultsRequest([result]));
    const snapshot = deps.builds.snapshots.get(buildId)?.[0];
    if (snapshot === undefined) throw new Error(`no snapshot in ${buildId}`);
    return snapshot.id;
  };
  const main = await createBuild(deps, project, createBuildRequest(sha('a')));
  await submit(main.build.id, storyResult('s', { imageHash: baseline }));
  /** A build of pull request `prNumber` that captured `image`; answers with its snapshot's id. */
  const push = async (prNumber: number, image: string, matchedApprovalHash: string | null) => {
    deps.clock.advance(1000);
    const line = { branch: `feature-${String(prNumber)}`, prNumber, mergeBaseSha: sha('a') };
    const { build } = await createBuild(deps, project, prBuildRequest(sha('b'), line));
    const diff = { baselineHash: baseline, diffPixels: 5000, diffRatio: 0.1 };
    const capture = { state: 'changed', imageHash: image, matchedApprovalHash, ...diff } as const;
    return submit(build.id, storyResult('s', capture));
  };
  const snapshot = async (id: string) => {
    const found = await deps.builds.findSnapshotById(id);
    return { review: found?.review, matched: found?.matchedApprovalHash };
  };
  return { ...reviewed, push, snapshot };
}

describe('a capture that passed as an approved image', () => {
  it('waits again when that approval is undone, and passes again once it is back', async () => {
    const { deps, octocat, push, snapshot } = await setup('undone');
    const first = await push(1, blue, null);
    await reviewSnapshot(deps, octocat, first, 'approve');
    const noisy = await push(1, almostBlue, blue);
    expect(await snapshot(noisy)).toEqual({ review: 'approved', matched: blue });

    await reviewSnapshot(deps, octocat, first, 'undo');
    expect(await snapshot(noisy)).toEqual({ review: 'pending', matched: blue });

    await reviewSnapshot(deps, octocat, first, 'approve');
    expect(await snapshot(noisy)).toEqual({ review: 'approved', matched: blue });
  });

  it('keeps its review when the approval of another image is undone', async () => {
    const { deps, octocat, push, snapshot } = await setup('another');
    await reviewSnapshot(deps, octocat, await push(1, blue, null), 'approve');
    const other = await push(2, green, null);
    await reviewSnapshot(deps, octocat, other, 'approve');
    const noisy = await push(1, almostBlue, blue);

    await reviewSnapshot(deps, octocat, other, 'undo');

    expect(await snapshot(noisy)).toEqual({ review: 'approved', matched: blue });
  });

  it('keeps its review as long as the approval of its own image stands', async () => {
    const { deps, octocat, push, snapshot } = await setup('own');
    const first = await push(1, blue, null);
    const own = await push(2, almostBlue, null);
    await reviewSnapshot(deps, octocat, first, 'approve');
    const noisy = await push(1, almostBlue, blue);
    await reviewSnapshot(deps, octocat, own, 'approve');

    await reviewSnapshot(deps, octocat, first, 'undo');

    expect(await snapshot(noisy)).toEqual({ review: 'approved', matched: blue });
  });

  it('withdraws the approval it matched when it is denied, and leaves the others', async () => {
    const { deps, octocat, push } = await setup('denied');
    await reviewSnapshot(deps, octocat, await push(1, blue, null), 'approve');
    await reviewSnapshot(deps, octocat, await push(2, green, null), 'approve');

    await reviewSnapshot(deps, octocat, await push(1, almostBlue, blue), 'deny');

    const left = deps.approvals.all.filter(({ fromHash }) => fromHash === baseline);
    expect(left.map(({ toHash }) => toHash)).toEqual([green]);
  });

  it('does not say so when that approval was withdrawn before the results came', async () => {
    const { push, snapshot, deps, project } = await setup('gone');
    await deps.images.recordUpload(project.id, blue, deps.clock.now());

    expect(await snapshot(await push(1, almostBlue, blue))).toEqual({
      review: 'pending',
      matched: null,
    });
  });
});

describe('a build from before the matched image was stored', () => {
  it('loses its review with the last image that was approved when it was opened', async () => {
    const { deps, project, octocat } = await reviewedProject('guessed');
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
    await reviewableBuild(deps, project, 'b2', [changed('a', '4')]);
    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    deps.clock.advance(1000);
    await reviewSnapshot(deps, octocat, 'b2-a', 'approve');
    deps.clock.advance(1000);
    const passed = { ...changed('a', '3'), review: 'approved' } as const;
    await reviewableBuild(deps, project, 'b3', [passed]);

    await reviewSnapshot(deps, octocat, 'b1-a', 'undo');
    expect((await deps.builds.findSnapshotById('b3-a'))?.review).toBe('approved');
    await reviewSnapshot(deps, octocat, 'b2-a', 'undo');
    expect((await deps.builds.findSnapshotById('b3-a'))?.review).toBe('pending');
  });
});

describe('a build that is owed the approval of the image its capture passed as', () => {
  it('gets it like one that is changed at once', async () => {
    const { deps, project, octocat } = await reviewedProject('owed-lookalike');
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
    for (let i = 2; i <= 12; i += 1) {
      const line = { branch: `feature-${String(i)}`, prNumber: 100 + i };
      const noisy = { ...changed('a', '3'), matchedApprovalHash: imageHash('2') };
      await reviewableBuild(deps, project, `b${String(i)}`, [noisy], line);
    }

    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    expect((await deps.builds.findSnapshotById('b2-a'))?.review).toBe('pending');
    deps.clock.advance(6_000);
    await sendDueChecks(deps);

    expect((await deps.builds.findSnapshotById('b2-a'))?.review).toBe('approved');
  });
});
