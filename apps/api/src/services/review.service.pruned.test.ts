import { describe, expect, it } from 'vitest';

import { changed, reviewableBuild, reviewedProject } from '../../test/support/reviews.ts';
import { reviewSnapshot } from './review.service.ts';

const day = 24 * 3_600_000;

describe('a review of a build that lost its unchanged stories', () => {
  it('still counts them, as the page says how many there were', async () => {
    const { deps, project, octocat } = await reviewedProject('pruned');
    const unchanged = { state: 'unchanged', review: 'approved' } as const;
    await reviewableBuild(deps, project, 'b1', [
      { ...changed('a', '2'), review: 'denied' },
      { ...unchanged, storyId: 'b' },
      { ...unchanged, storyId: 'c', state: 'skipped' },
    ]);
    deps.clock.advance(day);
    await reviewableBuild(deps, project, 'b2', [{ ...unchanged, storyId: 'a' }], {
      baselineBuildId: 'main',
    });
    const now = deps.clock.now();
    expect(await deps.builds.prune({ createdBefore: now, maxSnapshots: 9 }, now)).toHaveLength(1);

    const reviewed = await reviewSnapshot(deps, octocat, 'b1-a', 'approve');

    expect(reviewed).toMatchObject({
      summary: { status: 'accepted' },
      counts: { changed: 1, unchanged: 1, skipped: 1 },
    });
    expect(await deps.builds.findAnyById('b1')).toMatchObject({
      status: 'accepted',
      tally: { counts: { changed: 1, unchanged: 1, skipped: 1 } },
    });
  });
});
