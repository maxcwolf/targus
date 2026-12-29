import { describe, expect, it } from 'vitest';

import { changed, reviewableBuild, reviewsOf } from '../../test/support/reviews.ts';
import { deliver, inShort, notifiedProject } from '../../test/support/webhooks.ts';
import { announceResults } from './announce.ts';
import { sendDueChecks } from './check-repair.ts';
import { reviewSnapshot } from './review.service.ts';

/** b1, and 11 pull requests with its change: one more than a review changes at once, which is b2. */
async function oneTooMany(key: string) {
  const setup = await notifiedProject(key);
  const { deps, project } = setup;
  await reviewableBuild(deps, project, 'b1', [changed('a', '2')]);
  for (let i = 2; i <= 12; i += 1) {
    const line = { branch: `feature-${String(i)}`, prNumber: 100 + i };
    await reviewableBuild(deps, project, `b${String(i)}`, [changed('a', '2')], line);
  }
  const left = await deps.builds.findAnyById('b2');
  if (left === null) throw new Error('no build b2');
  await announceResults(deps, project, left);
  const told = async () =>
    (await deliver(deps, project.id)).filter((event) => inShort(event).startsWith('#2 '));
  expect((await told()).map(inShort)).toEqual(['#2 build.needs_review']);
  const later = async () => {
    deps.clock.advance(6_000);
    await sendDueChecks(deps);
  };
  return { ...setup, told, later };
}

describe('a review a build is owed', () => {
  it('is told like any other, in the name of whoever approved', async () => {
    const { deps, octocat, told, later } = await oneTooMany('owed-told');
    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    expect(await told()).toEqual([]);

    await later();

    expect(await told()).toMatchObject([
      { type: 'build.reviewed', data: { outcome: 'approved', by: 'octocat' } },
    ]);
  });

  it('leaves what somebody decided in the build meanwhile', async () => {
    const { deps, octocat, hubot, later } = await oneTooMany('owed-decided');
    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    await reviewSnapshot(deps, hubot, 'b2-a', 'deny');
    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');

    await later();

    expect(await reviewsOf(deps, 'b2')).toEqual({ 'b2-a': 'denied' });
  });

  it('is tried again when the database fails', async () => {
    const { deps, octocat, later } = await oneTooMany('owed-failed');
    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    const listFrom = deps.approvals.listFrom.bind(deps.approvals);
    deps.approvals.listFrom = () => Promise.reject(new Error('no database'));
    await later();
    expect(await reviewsOf(deps, 'b2')).toEqual({ 'b2-a': 'pending' });

    deps.approvals.listFrom = listFrom;
    await later();

    expect(await reviewsOf(deps, 'b2')).toEqual({ 'b2-a': 'approved' });
  });

  it('waits again when the only approval left is of another image', async () => {
    const { deps, project, octocat, later } = await oneTooMany('owed-other-image');
    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    const line = { branch: 'other', prNumber: 200 };
    await reviewableBuild(deps, project, 'b13', [changed('a', '4')], line);
    await reviewSnapshot(deps, octocat, 'b13-a', 'approve');
    await later();
    expect(await reviewsOf(deps, 'b2')).toEqual({ 'b2-a': 'approved' });

    await reviewSnapshot(deps, octocat, 'b1-a', 'undo');
    await later();

    expect(await reviewsOf(deps, 'b2')).toEqual({ 'b2-a': 'pending' });
  });
});
