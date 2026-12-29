import { describe, expect, it } from 'vitest';

import { asProject } from '../../test/support/in-memory.ts';
import { because, countedAs } from '../../test/support/quarantine.ts';
import { changed, reviewableBuild, reviewedProject } from '../../test/support/reviews.ts';
import { listSnapshots } from './build.service.ts';
import { listQuarantine, quarantineStory, releaseStory } from './quarantine.service.ts';

/** A build of a story in light, dark and with large text, and of a story that is gone in one. */
async function threeVariants(key: string) {
  const setup = await reviewedProject(key);
  const { deps, project } = setup;
  const records = ['default', 'dark', 'ax5'].map((variant) => ({
    ...changed('a', '2'),
    id: `b1-${variant}`,
    variant,
  }));
  const gone = {
    storyId: 'a',
    id: 'b1-gone',
    variant: 'gone',
    state: 'removed',
    review: 'approved',
  } as const;
  const other = { ...changed('b', '2'), id: 'b1-b' };
  await reviewableBuild(deps, project, 'b1', [...records, gone, other]);
  return setup;
}

describe('the variants of a story', () => {
  it('are quarantined together when asked to, listed as one story and released together', async () => {
    const setup = await threeVariants('q-variants');
    const { deps, project, octocat } = setup;
    const request = { reason: 'its clock runs', allVariants: true };

    const answer = await quarantineStory(deps, octocat, 'b1-dark', request);

    expect([...answer.variants].sort()).toEqual(['ax5', 'dark', 'default']);
    expect(answer.summary).toMatchObject({ status: 'pending', pendingCount: 1 });
    expect(await countedAs(setup, 'b1')).toEqual(['pending', 3]);
    const { stories } = await listQuarantine(deps, octocat, project.id);
    expect(stories).toMatchObject([
      { storyId: 'a', variants: ['ax5', 'dark', 'default'], latest: { build: { id: 'b1' } } },
    ]);

    await quarantineStory(deps, octocat, 'b1-default', because('see issue 4'));
    const { snapshots } = await listSnapshots(deps, asProject(project), 'b1');
    expect(snapshots.flatMap(({ quarantine }) => quarantine?.reason ?? [])).toEqual(
      Array(3).fill('see issue 4'),
    );

    const released = await releaseStory(deps, octocat, 'b1-ax5');
    expect([...released.variants].sort()).toEqual(['ax5', 'dark', 'default']);
    expect(await countedAs(setup, 'b1')).toEqual(['pending', 0]);
  });

  it('stay apart when they were quarantined apart', async () => {
    const setup = await threeVariants('q-apart');
    const { deps, project, octocat } = setup;
    await quarantineStory(deps, octocat, 'b1-dark', because('dark only'));
    deps.clock.advance(1000);

    const { variants } = await quarantineStory(deps, octocat, 'b1-default', {
      reason: 'the others',
      allVariants: true,
    });

    expect([...variants].sort()).toEqual(['ax5', 'default']);
    const { stories } = await listQuarantine(deps, octocat, project.id);
    expect(stories.map((story) => [story.quarantine.reason, story.variants])).toEqual([
      ['the others', ['ax5', 'default']],
      ['dark only', ['dark']],
    ]);
    await releaseStory(deps, octocat, 'b1-ax5');
    expect(await countedAs(setup, 'b1')).toEqual(['pending', 1]);
  });
});
