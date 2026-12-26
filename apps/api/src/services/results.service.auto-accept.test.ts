import type { StoryResult } from '@targus/core';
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
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { markUploaded } from '../../test/support/in-memory-images.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { createBuild } from './build.service.ts';
import { submitResults } from './results.service.ts';

// `targus run --auto-accept-changes` (ADR 0058): the server approves what the run changed, and signs
// for it, but nobody confirmed that most of the stories may go.

const [before, after] = [imageHash('1'), imageHash('2')];

const changed = (storyId: string) =>
  storyResult(storyId, {
    state: 'changed',
    imageHash: after,
    baselineHash: before,
    diffPixels: 99,
  });

/** A project whose first main build accepted `stories`, and how to publish a later build. */
async function setup(stories: readonly string[]) {
  const github = createRecordingGitHub();
  const deps = createTestDeps({ github });
  const project = await deps.projects.create(newProject('auto', { installationId: 42 }));
  const publish = async (
    results: StoryResult[],
    request = prBuildRequest(sha('b'), { mergeBaseSha: sha('a') }),
    autoAccept?: boolean,
  ) => {
    const { build } = await createBuild(deps, project, request);
    await markUploaded(deps.images, project.id, results);
    const body = resultsRequest(results, autoAccept === undefined ? {} : { autoAccept });
    const response = await submitResults(deps, project, build.id, body);
    return { response, snapshots: deps.builds.snapshots.get(build.id) ?? [] };
  };
  await publish(
    stories.map((story) => storyResult(story, { imageHash: before })),
    createBuildRequest(sha('a')),
  );
  return { deps, github, project, publish };
}

describe('submitResults with autoAccept', () => {
  it('approves changed and new stories as targus, and the check passes at once', async () => {
    const { github, publish } = await setup(['a']);

    const { response, snapshots } = await publish(
      [changed('a'), storyResult('fresh', { imageHash: after })],
      undefined,
      true,
    );

    expect(response.summary).toMatchObject({ status: 'accepted', pendingCount: 0 });
    expect(snapshots.map(({ review, reviewedBy }) => [review, reviewedBy])).toEqual([
      ['approved', 'targus'],
      ['approved', 'targus'],
    ]);
    expect(github.creates.at(-1)?.state).toEqual({
      status: 'completed',
      conclusion: 'success',
      summary: 'All visual changes approved',
    });
  });

  it('carries the acceptance to the next build with the same change', async () => {
    const { publish } = await setup(['a']);
    await publish([changed('a')], undefined, true);

    const next = await publish(
      [changed('a')],
      createBuildRequest(sha('c'), { mergeBaseSha: sha('a') }),
    );

    expect(next.response.summary).toMatchObject({ status: 'accepted', pendingCount: 0 });
  });
});

describe('a resend of results with autoAccept', () => {
  it('accepts the changes when the first attempt ended before it did', async () => {
    const { deps, github, project } = await setup(['a']);
    const { build } = await createBuild(
      deps,
      project,
      prBuildRequest(sha('b'), { mergeBaseSha: sha('a') }),
    );
    await markUploaded(deps.images, project.id, [changed('a')]);
    const body = resultsRequest([changed('a')], { autoAccept: true });
    const commit = deps.builds.commitReview.bind(deps.builds);
    deps.builds.commitReview = () => Promise.reject(new Error('the database went away'));
    await expect(submitResults(deps, project, build.id, body)).rejects.toThrow('went away');
    deps.builds.commitReview = commit;

    const { summary } = await submitResults(deps, project, build.id, body);

    expect(summary).toMatchObject({ status: 'accepted', pendingCount: 0 });
    expect(github.creates.at(-1)?.state).toMatchObject({ conclusion: 'success' });
  });
});

describe('what autoAccept leaves alone', () => {
  it('leaves errors failing and the loss of most stories to a reviewer', async () => {
    const stories = Array.from({ length: 12 }, (_, n) => `s${n}`);
    const { publish } = await setup(stories);

    const { response, snapshots } = await publish([changed('s0')], undefined, true);

    expect(response.summary).toMatchObject({ status: 'pending', pendingCount: 11 });
    expect(snapshots.find((s) => s.storyId === 's0')?.review).toBe('approved');
    const broken = storyResult('s0', {
      ...{ state: 'error', imageHash: null, width: null, height: null, error: 'boom' },
      baselineHash: before,
    });
    const failed = await publish(
      [broken, ...stories.slice(1).map(changed)],
      prBuildRequest(sha('d'), { mergeBaseSha: sha('a') }),
      true,
    );
    expect(failed.response.summary).toMatchObject({ status: 'failed', pendingCount: 0 });
  });

  it('waits for a reviewer without it', async () => {
    const { publish } = await setup(['a']);

    const { response } = await publish([changed('a')]);

    expect(response.summary).toMatchObject({ status: 'pending', pendingCount: 1 });
  });
});
