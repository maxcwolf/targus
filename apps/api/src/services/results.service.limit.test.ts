import { emptyTally, type StoryResult, type SubmitResultsRequest } from '@targus/core';
import { describe, expect, it } from 'vitest';

import type { Project } from '../ports/project-repository.ts';
import {
  createBuildRequest,
  imageHash,
  newProject,
  sha,
  storyResult,
} from '../../test/support/fixtures.ts';
import { markUploaded } from '../../test/support/in-memory-images.ts';
import { createTestDeps, testConfig, type TestDeps } from '../../test/support/in-memory.ts';
import { createBuild } from './build.service.ts';
import { submitResults } from './results.service.ts';

// One limit decides every story (ADR 0028): the server sends it with the build, and results the
// CLI judged with any other are refused.
const serverLimit = 50;

async function setup(): Promise<{ deps: TestDeps; project: Project }> {
  const deps = createTestDeps({ config: { ...testConfig, maxDiffPixels: serverLimit } });
  return { deps, project: await deps.projects.create(newProject('limit')) };
}

/** Story `s` as a capture that differs from its baseline, image 1. */
function differing(measured: Partial<StoryResult>): StoryResult {
  const hashes = { imageHash: imageHash('2'), baselineHash: imageHash('1') };
  return storyResult('s', { ...hashes, diffRatio: 0.00002, ...measured });
}

async function submit(
  deps: TestDeps,
  project: Project,
  buildId: string,
  request: SubmitResultsRequest,
) {
  await markUploaded(deps.images, project.id, request.results);
  return submitResults(deps, project, buildId, request);
}

/** A build on `sha('b')` whose baseline is an accepted build of story `s` with image 1. */
async function buildWithBaseline(deps: TestDeps, project: Project): Promise<string> {
  const first = (await createBuild(deps, project, createBuildRequest(sha('a')))).build.id;
  await submit(deps, project, first, {
    durationMs: 1,
    skipped: [],
    maxDiffPixels: project.maxDiffPixels ?? serverLimit,
    results: [storyResult('s', { imageHash: imageHash('1') })],
  });
  await deps.builds.commitReview(first, 0, {
    snapshotIds: (await deps.builds.listSnapshots(first)).map((snapshot) => snapshot.id),
    review: 'approved',
    reviewedBy: 'octocat',
    reviewedAt: deps.clock.now(),
    status: 'accepted',
    tally: emptyTally,
    approvals: { record: [], withdraw: [] },
    checkDueAt: null,
  });
  const request = createBuildRequest(sha('b'), { mergeBaseSha: sha('a') });
  return (await createBuild(deps, project, request)).build.id;
}

describe('how many pixels an unchanged story may differ by', () => {
  it('is sent with every new build', async () => {
    const { deps, project } = await setup();

    const response = await createBuild(deps, project, createBuildRequest(sha('a')));

    expect(response.maxDiffPixels).toBe(serverLimit);
  });

  it.each([
    ['at the limit', { diffPixels: serverLimit }, { state: 'unchanged', review: 'approved' }],
    ['above it', { diffPixels: serverLimit + 1 }, { state: 'changed', review: 'pending' }],
    [
      'with a size change and no other difference',
      { diffPixels: 0, sizeChanged: true },
      { state: 'changed', review: 'pending' },
    ],
  ])('decides a story %s', async (_name, measured, expected) => {
    const { deps, project } = await setup();
    const buildId = await buildWithBaseline(deps, project);

    const results = [differing(measured)];
    await submit(deps, project, buildId, {
      durationMs: 1,
      skipped: [],
      maxDiffPixels: serverLimit,
      results,
    });

    expect(deps.builds.snapshots.get(buildId)).toMatchObject([{ storyId: 's', ...expected }]);
  });

  it('is the project’s own when it has one', async () => {
    const { deps, project: created } = await setup();
    const project = { ...created, maxDiffPixels: 0 };
    const response = await createBuild(deps, project, createBuildRequest(sha('9')));
    const buildId = await buildWithBaseline(deps, project);

    const results = [differing({ diffPixels: 1 })];
    await submit(deps, project, buildId, { durationMs: 1, skipped: [], maxDiffPixels: 0, results });

    expect(response.maxDiffPixels).toBe(0);
    expect(deps.builds.snapshots.get(buildId)).toMatchObject([{ state: 'changed' }]);
  });

  it('refuses results judged with another one and stores nothing', async () => {
    const { deps, project } = await setup();
    const buildId = await buildWithBaseline(deps, project);

    const results = [differing({ diffPixels: 30 })];
    await expect(
      submit(deps, project, buildId, { durationMs: 1, skipped: [], maxDiffPixels: 20, results }),
    ).rejects.toMatchObject({
      code: 'conflict',
      message: expect.stringContaining('this project allows 50') as unknown,
    });
    expect(deps.builds.snapshots.get(buildId)).toBeUndefined();
  });
});
