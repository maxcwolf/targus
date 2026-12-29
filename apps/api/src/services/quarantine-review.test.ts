import type { CreateBuildRequest, StoryResult } from '@targus/core';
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
import { asProject } from '../../test/support/in-memory.ts';
import { because, countedAs, onMain } from '../../test/support/quarantine.ts';
import { changed, reviewableBuild, reviewedProject } from '../../test/support/reviews.ts';
import { createBuild, listSnapshots } from './build.service.ts';
import { quarantineStory } from './quarantine.service.ts';
import { submitResults } from './results.service.ts';
import { approveAll, reviewSnapshot } from './review.service.ts';

describe('reviewing a build with a quarantined story', () => {
  it('confirms its removal with the others when most stories are gone', async () => {
    const setup = await reviewedProject('q-gone');
    const { deps, project, octocat } = setup;
    await reviewableBuild(deps, project, 'main', [changed('a', '2')], onMain);
    await quarantineStory(deps, octocat, 'main-a', because('flaky'));
    const removed = ['a', 'b', 'c'].map((storyId) => ({ storyId, state: 'removed' }) as const);
    await reviewableBuild(deps, project, 'b1', removed);
    expect(await countedAs(setup, 'b1')).toEqual(['pending', 0]);

    const all = await approveAll(deps, octocat, 'b1');

    expect(all).toMatchObject({ approvedCount: 3, skippedCount: 0 });
    expect(await countedAs(setup, 'b1')).toEqual(['accepted', 0]);
  });

  it('approves it on its own, but not with all the others', async () => {
    const setup = await reviewedProject('q-all');
    const { deps, project, octocat } = setup;
    await reviewableBuild(deps, project, 'b1', [changed('a', '2'), changed('b', '3')]);
    await quarantineStory(deps, octocat, 'b1-a', because('flaky'));

    const all = await approveAll(deps, octocat, 'b1');

    expect(all).toMatchObject({ approvedCount: 1, skippedCount: 0 });
    expect(await deps.builds.findSnapshotById('b1-a')).toMatchObject({ review: 'pending' });
    expect(await countedAs(setup, 'b1')).toEqual(['accepted', 1]);

    await reviewSnapshot(deps, octocat, 'b1-a', 'approve');
    expect(await countedAs(setup, 'b1')).toEqual(['accepted', 0]);
  });

  it('counts a story quarantined while the decision was being made', async () => {
    const setup = await reviewedProject('q-race');
    const { deps, project, octocat, hubot } = setup;
    await reviewableBuild(deps, project, 'b1', [changed('a', '2'), changed('b', '3')]);
    const commitReview = deps.builds.commitReview.bind(deps.builds);
    let quarantining: Promise<unknown> | undefined;
    deps.builds.commitReview = async (...commit) => {
      quarantining ??= quarantineStory(deps, hubot, 'b1-a', because('flaky'));
      await quarantining;
      return commitReview(...commit);
    };
    // The quarantine's own commit must not wait for itself.
    const approving = reviewSnapshot(
      { ...deps, builds: { ...deps.builds } },
      octocat,
      'b1-b',
      'approve',
    );
    deps.builds.commitReview = commitReview;
    await approving;

    expect(await countedAs(setup, 'b1')).toEqual(['accepted', 1]);
  });
});

/** A project whose stories `a` and `b` have a baseline, and a pull request that changes both. */
async function changedBoth(key: string, autoAccept?: true) {
  const setup = await reviewedProject(key);
  const { deps, project, octocat } = setup;
  const submit = async (request: CreateBuildRequest, results: StoryResult[]) => {
    const { build } = await createBuild(deps, project, request);
    await markUploaded(deps.images, project.id, results);
    return {
      id: build.id,
      send: () =>
        submitResults(
          deps,
          project,
          build.id,
          resultsRequest(results, autoAccept && { autoAccept }),
        ),
    };
  };
  const stories = (to: string) =>
    ['a', 'b'].map((story) => storyResult(story, { imageHash: imageHash(to) }));
  const first = await submit(createBuildRequest(sha('a')), stories('1'));
  await first.send();
  const [seen] = await deps.builds.listSnapshots(first.id);
  const quarantine = () => quarantineStory(deps, octocat, seen?.id ?? '', because('flaky'));
  const pr = await submit(
    prBuildRequest(sha('b'), { mergeBaseSha: sha('a') }),
    stories('2').map((story) => ({
      ...story,
      state: 'changed' as const,
      baselineHash: imageHash('1'),
      diffPixels: 99,
    })),
  );
  return { setup, pr, quarantine };
}

describe('results of a build with a quarantined story', () => {
  it('knows of a story quarantined while they were being stored', async () => {
    const { setup, pr, quarantine } = await changedBoth('q-meanwhile');
    const { builds } = setup.deps;
    const complete = builds.completeWithResults.bind(builds);
    builds.completeWithResults = async (...results) => {
      await quarantine();
      return complete(...results);
    };

    await pr.send();

    expect(await countedAs(setup, pr.id)).toEqual(['pending', 1]);
    expect(setup.github.creates.at(-1)?.state.summary).toBe(
      '1 change awaiting review, 1 quarantined',
    );
  });

  it('says so in the list of its snapshots, and accepts the others only when asked to', async () => {
    const { setup, pr, quarantine } = await changedBoth('q-accept', true);
    await quarantine();

    const { summary } = await pr.send();

    expect(summary.status).toBe('accepted');
    const { snapshots } = await listSnapshots(setup.deps, asProject(setup.project), pr.id);
    expect(snapshots.map((s) => [s.storyId, s.review, s.quarantine?.reason])).toEqual([
      ['a', 'pending', 'flaky'],
      ['b', 'approved', undefined],
    ]);
  });
});
