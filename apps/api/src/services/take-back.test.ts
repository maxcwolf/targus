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

/** Story `a`, new and approved in b1 of a pull request without a baseline; b2 shows it as `after`. */
async function withoutBaseline(key: string, after: Partial<SnapshotRecord>) {
  const setup = await reviewedProject(key);
  const { deps, project, octocat } = setup;
  const added = { storyId: 'a', state: 'new', imageHash: imageHash('2') } as const;
  await reviewableBuild(deps, project, 'b1', [added]);
  await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
  const onFirst = { baselineBuildId: 'b1' };
  await reviewableBuild(deps, project, 'b2', [after, changed('c', '3')], onFirst);
  return setup;
}

describe('taking back an approval in a pull request that has no other baseline', () => {
  it.each(['undo', 'deny'] as const)(
    'is refused for %s once the pull request has a build that was compared with it',
    async (decision) => {
      const { deps, octocat } = await withoutBaseline(`own-${decision}`, unchanged('2'));

      await expect(reviewSnapshot(deps, octocat, 'b1-a', decision)).rejects.toMatchObject({
        code: 'conflict',
        message: expect.stringContaining('Build #2 of feature already has') as string,
      });

      expect(await reviewsOf(deps, 'b1')).toEqual({ 'b1-a': 'approved' });
    },
  );

  it('is possible while the story has not been captured again, or was changed since', async () => {
    const { deps, octocat } = await withoutBaseline('own-changed', {
      ...changed('a', '5'),
      baselineHash: imageHash('2'),
    });

    await reviewSnapshot(deps, octocat, 'b1-a', 'deny');

    expect(await reviewsOf(deps, 'b1')).toEqual({ 'b1-a': 'denied' });
  });

  it('is possible when later builds are compared with the default branch', async () => {
    const setup = await reviewedProject('own-compared');
    const { deps, project, octocat } = setup;
    await reviewableBuild(deps, project, 'b0', [unchanged('1')], main);
    const onMain = { baselineBuildId: 'b0' };
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')], onMain);
    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    // It moved, but its still part is that of the approved image, which it keeps (ADR 0056).
    const moving = { ...unchanged('2'), state: 'unstable', imageHash: imageHash('6') } as const;
    await reviewableBuild(deps, project, 'b2', [moving], onMain);

    await reviewSnapshot(deps, octocat, 'b1-a', 'deny');

    expect(await reviewsOf(deps, 'b1')).toEqual({ 'b1-a': 'denied' });
  });
});

/** Story `a`, new and approved in b1, a build of the branch from before it had a pull request. */
async function beforePullRequest(key: string) {
  const setup = await reviewedProject(key);
  const { deps, project, octocat } = setup;
  const added = { storyId: 'a', state: 'new', imageHash: imageHash('2') } as const;
  await reviewableBuild(deps, project, 'b1', [added], { prNumber: null, trigger: 'pr' });
  await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
  /** A build of the pull request, which has no baseline but its own builds. */
  const push = (id: string, a: Partial<SnapshotRecord>, baselineBuildId: string | null) =>
    reviewableBuild(deps, project, id, [a, changed('c', '3')], { trigger: 'pr', baselineBuildId });
  return { ...setup, added, push };
}

describe('taking back an approval given on the branch before it had a pull request', () => {
  it.each([
    ['undo', '2'],
    ['deny', '2'],
    // The pull request captured it a few pixels off, and is compared with that since (ADR 0056).
    ['deny', '4'],
  ] as const)('is refused for %s once the pull request has image %s', async (decision, image) => {
    const { deps, project, octocat, added, push } = await beforePullRequest(
      `before-${decision}-${image}`,
    );
    const matchedApprovalHash = image === '2' ? null : imageHash('2');
    const passed = { ...added, imageHash: imageHash(image), matchedApprovalHash };
    await push('b2', { ...passed, review: 'approved' }, null);
    await push('b3', unchanged(image), 'b2');
    // CI that builds every push too, so the newest build of the branch is not of the pull request.
    const ofPush = { prNumber: null, trigger: 'pr' } as const;
    await reviewableBuild(deps, project, 'b4', [changed('c', '3')], ofPush);

    await expect(reviewSnapshot(deps, octocat, 'b1-a', decision)).rejects.toMatchObject({
      code: 'conflict',
      message: expect.stringContaining('Build #3 of feature already has') as string,
    });

    expect(await reviewsOf(deps, 'b1')).toEqual({ 'b1-a': 'approved' });
  });

  it('takes it back in the first build of the pull request too', async () => {
    const { deps, octocat, added, push } = await beforePullRequest('before-first');
    await push('b2', { ...added, review: 'approved' }, null);

    await reviewSnapshot(deps, octocat, 'b1-a', 'deny');

    expect(await reviewsOf(deps, 'b1')).toEqual({ 'b1-a': 'denied' });
    expect(await reviewsOf(deps, 'b2')).toMatchObject({ 'b2-a': 'pending' });
  });
});
