import { describe, expect, it } from 'vitest';

import { imageHash } from '../../test/support/fixtures.ts';
import {
  changed,
  reviewableBuild,
  reviewedProject,
  reviewsOf,
} from '../../test/support/reviews.ts';
import type { SnapshotRecord } from '../ports/build-repository.ts';
import { reviewSnapshot, reviewSnapshots } from './review.service.ts';

const main = { branch: 'main', prNumber: null };

/** Story `a` as main shows it once image `image` is its baseline. */
const unchanged = (image: string): Partial<SnapshotRecord> => ({
  storyId: 'a',
  state: 'unchanged',
  review: 'approved',
  baselineHash: imageHash(image),
  imageHash: imageHash(image),
});

/** A change approved in pull request build b1, and merged: b2 of main captured `merged`. */
async function approvedAndMerged(key: string, merged: Partial<SnapshotRecord>) {
  const setup = await reviewedProject(key);
  const { deps, project, octocat } = setup;
  await reviewableBuild(deps, project, 'b1', [changed('a', '2'), changed('b', '3')]);
  await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
  deps.clock.advance(1000);
  await reviewableBuild(deps, project, 'b2', [{ ...merged, review: 'approved' }], main);
  return setup;
}

describe('taking back an approval once the default branch has gone on from it', () => {
  it.each([
    ['undo', '2'],
    ['deny', '2'],
    // One pixel off: it passed because it looked like image 2 (ADR 0056).
    ['undo', '4'],
  ] as const)('is refused for %s when its baseline is image %s', async (decision, image) => {
    const { deps, project, octocat } = await approvedAndMerged(
      `gone-on-${decision}-${image}`,
      changed('a', image),
    );
    await reviewableBuild(deps, project, 'b3', [unchanged(image)], main);

    await expect(reviewSnapshot(deps, octocat, 'b1-a', decision)).rejects.toMatchObject({
      code: 'conflict',
      message: expect.stringContaining('Build #3 of main already has') as string,
    });

    expect(await reviewsOf(deps, 'b1')).toEqual({ 'b1-a': 'approved', 'b1-b': 'pending' });
    expect(deps.approvals.all).toHaveLength(1);
  });

  it('is refused for all of several stories when it would do nothing for one', async () => {
    const { deps, project, octocat } = await approvedAndMerged('batch', changed('a', '2'));
    await reviewableBuild(deps, project, 'b3', [unchanged('2')], main);
    const request = { decision: 'deny' as const, snapshotIds: ['b1-a', 'b1-b'] };

    await expect(reviewSnapshots(deps, octocat, 'b1', request)).rejects.toMatchObject({
      code: 'conflict',
    });

    expect(await reviewsOf(deps, 'b1')).toEqual({ 'b1-a': 'approved', 'b1-b': 'pending' });
  });
});

describe('taking back an approval the default branch only has from it', () => {
  it('takes it back there too', async () => {
    const { deps, octocat } = await approvedAndMerged('only-merged', changed('a', '2'));

    await reviewSnapshot(deps, octocat, 'b1-a', 'undo');

    expect(await reviewsOf(deps, 'b2')).toEqual({ 'b2-a': 'pending' });
  });

  it('is possible in the newest build of the default branch', async () => {
    const { deps, octocat } = await approvedAndMerged('in-main', changed('a', '2'));

    await reviewSnapshot(deps, octocat, 'b2-a', 'deny');

    expect(await reviewsOf(deps, 'b2')).toEqual({ 'b2-a': 'denied' });
  });

  it('is possible when the default branch has another image since', async () => {
    const { deps, project, octocat } = await approvedAndMerged('another', changed('a', '2'));
    await reviewableBuild(deps, project, 'b3', [unchanged('5')], main);

    await reviewSnapshot(deps, octocat, 'b1-a', 'undo');

    expect(await reviewsOf(deps, 'b1')).toMatchObject({ 'b1-a': 'pending' });
  });
});
