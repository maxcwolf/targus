import type { SkippedStory, StoryResult } from '@targus/core';
import { describe, expect, it } from 'vitest';

import {
  createBuildRequest,
  imageHash,
  newProject,
  prBuildRequest,
  resultsRequest,
  sha,
  storyResult,
} from '../../test/support/fixtures.ts';
import { markUploaded } from '../../test/support/in-memory-images.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { createBuild } from './build.service.ts';
import { submitResults } from './results.service.ts';

// The run prints and writes the counts it is answered with: only the server knows them all.

const [before, after] = [imageHash('1'), imageHash('2')];

const changed = (storyId: string) =>
  storyResult(storyId, {
    ...{ state: 'changed', imageHash: after },
    ...{ baselineHash: before, diffPixels: 99 },
  });
const same = (storyId: string, variant = 'default') =>
  storyResult(storyId, { variant, imageHash: before });

interface Asked {
  readonly skipped?: SkippedStory[];
  readonly autoAccept?: boolean;
}

/** A project whose first main build accepted `stories`, and how to publish the pull request. */
async function setup(stories: StoryResult[]) {
  const deps = createTestDeps();
  const project = await deps.projects.create(newProject('counts'));
  const publish = async (
    results: StoryResult[],
    asked: Asked = {},
    request = prBuildRequest(sha('b'), { mergeBaseSha: sha('a') }),
  ) => {
    const { build } = await createBuild(deps, project, request);
    await markUploaded(deps.images, project.id, results);
    const submit = () =>
      submitResults(deps, project, build.id, resultsRequest(results, { ...asked }));
    return { response: await submit(), submit };
  };
  const quarantine = async (storyId: string) => {
    const user = await deps.users.upsertByGithubId({
      ...{ id: 'u7', githubId: 7, login: 'octocat', avatarUrl: 'https://avatars.test/7' },
      now: deps.clock.now(),
    });
    await deps.quarantine.add({
      ...{ projectId: project.id, platform: 'ios', storyId, variants: ['default'] },
      ...{ reason: 'flaky', createdBy: user.id, createdAt: deps.clock.now() },
    });
  };
  await publish(stories, {}, createBuildRequest(sha('a')));
  return { deps, project, publish, quarantine };
}

describe('the counts of a results submission', () => {
  it('set a quarantined change aside, for a resend too', async () => {
    const { publish, quarantine } = await setup([same('a'), same('b')]);
    await quarantine('a');

    const { response, submit } = await publish([changed('a'), same('b')]);

    expect(response.counts).toMatchObject({ unchanged: 1, changed: 0, quarantined: 1 });
    expect((await submit()).counts).toEqual(response.counts);
  });

  it('are those after the run accepted its own changes', async () => {
    const { deps, publish } = await setup([same('a')]);

    const { response } = await publish([changed('a')], { autoAccept: true });

    expect(response.summary.status).toBe('accepted');
    expect(response.counts).toEqual(deps.builds.builds[1]?.tally.counts);
    expect(response.counts).toMatchObject({ changed: 1 });
  });

  it('have the other variants of a story that failed as skipped', async () => {
    const { publish } = await setup([same('a'), same('a', 'dark')]);
    const noImage = { imageHash: null, width: null, height: null };

    const { response } = await publish([
      storyResult('a', { ...noImage, state: 'error', error: 'boom' }),
    ]);

    expect(response.counts).toMatchObject({ error: 1, skipped: 1, removed: 0 });
  });

  it('have a story that a filter left out as what it still waits for', async () => {
    const { publish } = await setup([same('a'), same('b')]);
    await publish([changed('a'), same('b')]);

    const { response } = await publish([same('b')], {
      skipped: [{ storyId: 'a', reason: 'filter' }],
    });

    expect(response.summary.pendingCount).toBe(1);
    expect(response.counts).toMatchObject({ changed: 1, skipped: 0 });
  });
});
