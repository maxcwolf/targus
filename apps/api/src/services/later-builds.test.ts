import { describe, expect, it, vi } from 'vitest';

import { imageHash } from '../../test/support/fixtures.ts';
import {
  changed,
  reviewableBuild,
  reviewedProject,
  reviewsOf,
} from '../../test/support/reviews.ts';
import { approveAll, reviewSnapshot, reviewSnapshots } from './review.service.ts';

type Setup = Awaited<ReturnType<typeof reviewedProject>>;

const statusOf = async ({ deps }: Setup, id: string) => (await deps.builds.findAnyById(id))?.status;

describe('an approval in a build that is no longer the newest', () => {
  it('reaches the same change in later builds, on any branch, and their checks', async () => {
    const setup = await reviewedProject('later');
    const { deps, github, project, octocat } = setup;
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
    await reviewableBuild(deps, project, 'b2', [changed('a', '2'), changed('b', '3')]);
    const main = { branch: 'main', prNumber: null };
    await reviewableBuild(deps, project, 'b3', [changed('a', '2')], main);

    await approveAll(deps, octocat, 'b1');

    expect(await reviewsOf(deps, 'b2')).toEqual({ 'b2-a': 'approved', 'b2-b': 'pending' });
    expect(await deps.builds.findSnapshotById('b2-a')).toMatchObject({ reviewedBy: null });
    expect([await statusOf(setup, 'b2'), await statusOf(setup, 'b3')]).toEqual([
      'pending',
      'accepted',
    ]);
    const shown = github.updates.map(({ detailsUrl, state }) => [
      detailsUrl.split('/').at(-1),
      state.status,
    ]);
    expect(shown).toEqual([
      ['b1', 'completed'],
      ['b3', 'completed'],
      ['b2', 'in_progress'],
    ]);
    expect(deps.approvals.all).toHaveLength(1);
  });

  it('leaves earlier builds, other changes and denied ones as they are', async () => {
    const { deps, project, octocat, hubot } = await reviewedProject('kept');
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
    await reviewableBuild(deps, project, 'b2', [changed('a', '2')]);
    await reviewableBuild(deps, project, 'b3', [changed('a', '3')]);
    await reviewableBuild(deps, project, 'b4', [{ ...changed('a', '2'), variant: 'dark' }]);
    const fromAnother = { ...changed('a', '2'), baselineHash: imageHash('9') };
    await reviewableBuild(deps, project, 'b5', [fromAnother]);
    await reviewableBuild(deps, project, 'b6', [changed('a', '2')]);
    await reviewSnapshot(deps, hubot, 'b6-a', 'deny');

    await reviewSnapshot(deps, octocat, 'b2-a', 'approve');

    const reviews = await Promise.all(
      ['b1', 'b3', 'b4', 'b5', 'b6'].map((id) => reviewsOf(deps, id)),
    );
    expect(reviews.flatMap((review) => Object.values(review))).toEqual([
      'pending',
      'pending',
      'pending',
      'pending',
      'denied',
    ]);
  });
});

describe('an approval while GitHub is slow', () => {
  it('reaches the later builds first, so that taking it back at once finds them', async () => {
    const setup = await reviewedProject('slow');
    const { deps, github, project, octocat, hubot } = setup;
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
    await reviewableBuild(deps, project, 'b2', [changed('a', '2')]);
    let answer = (): void => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const updateCheckRun = github.updateCheckRun.bind(github);
    github.updateCheckRun = async (...args) => {
      await answered;
      await updateCheckRun(...args);
    };

    const approving = reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    await vi.waitFor(async () => {
      expect(await reviewsOf(deps, 'b2')).toEqual({ 'b2-a': 'approved' });
    });
    const undoing = reviewSnapshot(deps, hubot, 'b1-a', 'undo');
    await vi.waitFor(async () => {
      expect(await reviewsOf(deps, 'b2')).toEqual({ 'b2-a': 'pending' });
    });
    answer();
    await Promise.all([approving, undoing]);

    expect(await reviewsOf(deps, 'b2')).toEqual({ 'b2-a': 'pending' });
    expect(github.updates.at(-1)?.state.status).toBe('in_progress');
  });
});

describe('an approval that cannot be passed on', () => {
  it('is stored, and reaches the other later builds, when one of them cannot be changed', async () => {
    const { deps, project, octocat } = await reviewedProject('best-effort');
    for (const id of ['b1', 'b2', 'b3']) {
      await reviewableBuild(deps, project, id, [changed('a', '2')]);
    }
    const commitReview = deps.builds.commitReview.bind(deps.builds);
    deps.builds.commitReview = (buildId, ...rest) =>
      buildId === 'b3' ? Promise.resolve(false) : commitReview(buildId, ...rest);

    const response = await reviewSnapshot(deps, octocat, 'b1-a', 'approve');

    expect(response.summary.status).toBe('accepted');
    expect(await reviewsOf(deps, 'b2')).toEqual({ 'b2-a': 'approved' });
    expect(await reviewsOf(deps, 'b3')).toEqual({ 'b3-a': 'pending' });
    expect(deps.log.warnings).toEqual([expect.objectContaining({ event: 'review_not_passed_on' })]);
  });
});

describe('taking back an approval', () => {
  async function approvedTwice(key: string) {
    const setup = await reviewedProject(key);
    const { deps, project, octocat } = setup;
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
    await reviewableBuild(deps, project, 'b2', [changed('a', '2')]);
    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    expect(await reviewsOf(deps, 'b2')).toEqual({ 'b2-a': 'approved' });
    return setup;
  }

  it.each(['undo', 'deny'] as const)(
    'with %s has later builds ask again for what they had from it',
    async (decision) => {
      const setup = await approvedTwice(`back-${decision}`);

      await reviewSnapshot(setup.deps, setup.octocat, 'b1-a', decision);

      expect(await reviewsOf(setup.deps, 'b2')).toEqual({ 'b2-a': 'pending' });
      expect(await statusOf(setup, 'b2')).toBe('pending');
      expect(setup.github.updates.at(-1)?.state.status).toBe('in_progress');
      expect(setup.deps.approvals.all).toEqual([]);
    },
  );

  it('leaves what somebody approved there', async () => {
    const { deps, project, octocat, hubot } = await approvedTwice('back-kept');
    await reviewSnapshot(deps, hubot, 'b2-a', 'approve');
    await reviewableBuild(deps, project, 'b3', [
      { ...changed('a', '2'), review: 'approved', reviewedBy: 'targus' },
    ]);

    await reviewSnapshot(deps, octocat, 'b1-a', 'undo');

    expect([await reviewsOf(deps, 'b2'), await reviewsOf(deps, 'b3')]).toEqual([
      { 'b2-a': 'approved' },
      { 'b3-a': 'approved' },
    ]);
  });

  it('reaches a capture that passed because it looked like the approved image', async () => {
    const { deps, project, octocat } = await approvedTwice('back-alike');
    deps.clock.advance(1000);
    // One pixel off: stored as approved, with no approval of its own (ADR 0056).
    await reviewableBuild(deps, project, 'b3', [{ ...changed('a', '4'), review: 'approved' }]);

    await reviewSnapshot(deps, octocat, 'b1-a', 'undo');

    expect(await reviewsOf(deps, 'b3')).toEqual({ 'b3-a': 'pending' });
  });
});

describe('undoing a decision', () => {
  it('leaves the story waiting for a review, as if nobody had decided', async () => {
    const { deps, github, project, octocat } = await reviewedProject('undo');
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
    const before = await deps.builds.findSnapshotById('b1-a');
    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');

    const undone = await reviewSnapshot(deps, octocat, 'b1-a', 'undo');

    expect(undone.snapshot).toEqual(before);
    expect(undone.summary).toMatchObject({ status: 'pending', pendingCount: 1 });
    expect(github.updates.at(-1)?.state.status).toBe('in_progress');
    expect(deps.approvals.all).toEqual([]);

    const again = await reviewSnapshot(deps, octocat, 'b1-a', 'undo');
    expect(again.snapshot).toEqual(before);
    expect(github.updates).toHaveLength(2);
  });

  it('of a denial keeps an approval somebody gave the change since', async () => {
    const { deps, project, octocat, hubot } = await reviewedProject('undo-deny');
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
    await reviewSnapshot(deps, octocat, 'b1-a', 'deny');
    await reviewableBuild(deps, project, 'b2', [changed('a', '2')]);
    await reviewSnapshot(deps, hubot, 'b2-a', 'approve');

    await reviewSnapshot(deps, octocat, 'b1-a', 'undo');

    expect(await reviewsOf(deps, 'b1')).toEqual({ 'b1-a': 'pending' });
    expect(deps.approvals.all).toMatchObject([{ approvedBy: 'hubot' }]);
  });

  it('takes several at once', async () => {
    const { deps, project, octocat } = await reviewedProject('undo-many');
    await reviewableBuild(deps, project, 'b1', [changed('a', '2'), changed('b', '3')]);
    await approveAll(deps, octocat, 'b1');

    const response = await reviewSnapshots(deps, octocat, 'b1', {
      decision: 'undo',
      snapshotIds: ['b1-a', 'b1-b'],
    });

    expect(response).toMatchObject({ decidedCount: 2, summary: { pendingCount: 2 } });
    expect(deps.approvals.all).toEqual([]);
  });
});
