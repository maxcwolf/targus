import { describe, expect, it } from 'vitest';

import { because, countedAs, lastCheck, onMain, unchanged } from '../../test/support/quarantine.ts';
import { changed, reviewableBuild, reviewedProject } from '../../test/support/reviews.ts';
import {
  getFlakiness,
  listQuarantine,
  quarantineStory,
  releaseStory,
} from './quarantine.service.ts';
import { reviewSnapshot } from './review.service.ts';

describe('quarantineStory', () => {
  it('takes the story out of the check of the build it is seen in, and says who, when and why', async () => {
    const setup = await reviewedProject('q-one');
    const { deps, project, octocat } = setup;
    await reviewableBuild(deps, project, 'b1', [changed('a', '2'), { storyId: 'b' }]);
    await reviewSnapshot(deps, octocat, 'b1-b', 'approve');

    const answer = await quarantineStory(deps, octocat, 'b1-a', because('shows the time'));

    expect(answer.quarantine).toEqual({
      reason: 'shows the time',
      by: { login: 'octocat', avatarUrl: octocat.user.avatarUrl },
      at: deps.clock.now().toISOString(),
    });
    expect(answer.summary).toMatchObject({ status: 'accepted', pendingCount: 0 });
    expect(answer.counts).toMatchObject({ quarantined: 1, changed: 0 });
    expect(answer.variants).toEqual(['default']);
    expect(await countedAs(setup, 'b1')).toEqual(['accepted', 1]);
    expect(lastCheck(setup, 'b1')).toBe('All visual changes approved, 1 quarantined');
    // It is still a change that waits for a review.
    expect(await deps.builds.findSnapshotById('b1-a')).toMatchObject({ review: 'pending' });
  });

  it('lets a story that failed to render pass, and leaves its other variants and targets apart', async () => {
    const setup = await reviewedProject('q-error');
    const { deps, project, octocat } = setup;
    const broken = { storyId: 'a', state: 'error', imageHash: null, error: 'boom' } as const;
    await reviewableBuild(deps, project, 'b1', [broken]);
    await reviewableBuild(deps, project, 'b2', [{ ...broken, variant: 'dark' }]);
    await reviewableBuild(deps, project, 'b3', [broken], { platform: 'web' });
    await reviewableBuild(deps, project, 'b4', [broken], { target: 'dark' });

    await quarantineStory(deps, octocat, 'b1-a', because('flaky'));

    expect(await countedAs(setup, 'b1')).toEqual(['passed', 1]);
    expect(await countedAs(setup, 'b2')).toEqual(['failed', 0]);
    expect(await countedAs(setup, 'b3')).toEqual(['failed', 0]);
    expect(await countedAs(setup, 'b4')).toEqual(['passed', 1]);
  });
});

describe('quarantineStory, beyond the build it is seen in', () => {
  it('frees the newest build it holds back of each branch and pull request', async () => {
    const setup = await reviewedProject('q-lines');
    const { deps, project, octocat } = setup;
    await reviewableBuild(deps, project, 'old', [changed('a', '2')], { prNumber: 1 });
    await reviewableBuild(deps, project, 'pr1', [changed('a', '3')], { prNumber: 1 });
    await reviewableBuild(deps, project, 'main', [changed('a', '3')], onMain);
    await reviewableBuild(deps, project, 'seen', [changed('a', '4')], { prNumber: 2 });

    await quarantineStory(deps, octocat, 'seen-a', because('flaky'));

    const counted = await Promise.all(
      ['old', 'pr1', 'main', 'seen'].map((id) => countedAs(setup, id)),
    );
    expect(counted).toEqual([
      ['pending', 0],
      ['passed', 1],
      ['passed', 1],
      ['passed', 1],
    ]);
    expect(lastCheck(setup, 'main')).toBe('Nothing to review, 1 quarantined');
  });

  it('keeps the reason of whoever was first, who can change it, and counts the build again', async () => {
    const setup = await reviewedProject('q-twice');
    const { deps, project, octocat, hubot } = setup;
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
    await quarantineStory(deps, octocat, 'b1-a', because('first'));
    // Stored with the quarantine unknown, as a build that finished in that moment would be.
    await reviewableBuild(deps, project, 'b2', [changed('a', '2')]);

    const answer = await quarantineStory(deps, hubot, 'b2-a', because('second'));

    expect(answer.quarantine).toMatchObject({ reason: 'first', by: { login: 'octocat' } });
    expect(await countedAs(setup, 'b2')).toEqual(['passed', 1]);

    const { quarantine } = await quarantineStory(deps, octocat, 'b2-a', because('see issue 4'));
    expect(quarantine).toEqual({ ...answer.quarantine, reason: 'see issue 4' });
  });
});

describe('quarantineStory, when something goes wrong', () => {
  it('stands when the other builds cannot be read, and the check of this one is sent', async () => {
    const setup = await reviewedProject('q-unread');
    const { deps, project, octocat } = setup;
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
    deps.builds.listRecentCaptures = () => Promise.reject(new Error('D1 is busy'));

    const answer = await quarantineStory(deps, octocat, 'b1-a', because('flaky'));

    expect(answer.summary.status).toBe('passed');
    expect(lastCheck(setup, 'b1')).toBe('Nothing to review, 1 quarantined');
    expect(deps.log.warnings).toEqual([
      expect.objectContaining({ event: 'quarantine_not_applied' }),
    ]);
  });

  it('stands when another build cannot be counted again, which is logged', async () => {
    const setup = await reviewedProject('q-stuck');
    const { deps, project, octocat } = setup;
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')], onMain);
    await reviewableBuild(deps, project, 'b2', [changed('a', '2')]);
    const commitReview = deps.builds.commitReview.bind(deps.builds);
    deps.builds.commitReview = (buildId, ...rest) =>
      buildId === 'b1' ? Promise.resolve(false) : commitReview(buildId, ...rest);

    const answer = await quarantineStory(deps, octocat, 'b2-a', because('flaky'));

    expect(answer.summary.status).toBe('passed');
    expect(deps.log.warnings).toEqual([
      expect.objectContaining({ event: 'quarantine_not_applied' }),
    ]);
  });
});

describe('releaseStory', () => {
  it('has the story decide the checks again, and is no error twice', async () => {
    const setup = await reviewedProject('q-back');
    const { deps, project, octocat, hubot } = setup;
    await reviewableBuild(deps, project, 'b1', [changed('a', '2')], onMain);
    await reviewableBuild(deps, project, 'b2', [changed('a', '2')]);
    await quarantineStory(deps, octocat, 'b2-a', because('flaky'));

    const answer = await releaseStory(deps, hubot, 'b2-a');

    expect(answer).toMatchObject({ quarantine: null, summary: { status: 'pending' } });
    expect(await countedAs(setup, 'b1')).toEqual(['pending', 0]);
    expect(lastCheck(setup, 'b2')).toBe('No baseline yet: 1 new snapshot awaiting review');
    expect(await listQuarantine(deps, octocat, project.id)).toEqual({ stories: [] });
    expect(await releaseStory(deps, hubot, 'b2-a')).toMatchObject({ quarantine: null });
  });
});

describe('getFlakiness', () => {
  it('counts the captures that differed and the signs of a flaky story, per branch', async () => {
    const { deps, project, octocat } = await reviewedProject('q-hint');
    const unstable = { ...changed('a', '7'), state: 'unstable' } as const;
    const looks = [changed('a', '2'), unchanged, changed('a', '2'), unchanged, unstable];
    for (const [index, look] of looks.entries()) {
      await reviewableBuild(deps, project, `b${String(index)}`, [look], onMain);
    }
    await reviewableBuild(deps, project, 'pr', [unchanged]);

    expect(await getFlakiness(deps, octocat, 'pr-a')).toEqual({
      captures: 6,
      differed: 3,
      steady: 1,
      unstable: 1,
      returned: 2,
      scattered: 0,
    });
  });

  it('counts the pull requests that each show another look, and one in two targets once', async () => {
    const { deps, project, octocat } = await reviewedProject('q-clock');
    for (const [index, diffPixels] of [700, 912, 655].entries()) {
      const clock = { ...changed('a', String(index + 2)), diffPixels };
      await reviewableBuild(deps, project, `b${String(index)}`, [clock], { prNumber: index + 1 });
    }
    const tablet = { ...changed('a', '8'), diffPixels: 90 };
    await reviewableBuild(deps, project, 'tab', [tablet], { prNumber: 3, target: 'tablet' });

    expect(await getFlakiness(deps, octocat, 'b0-a')).toMatchObject({ scattered: 3, returned: 0 });
  });
});
