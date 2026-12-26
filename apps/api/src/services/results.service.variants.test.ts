import type { StoryResult } from '@targus/core';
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
import { createTestDeps, type TestDeps } from '../../test/support/in-memory.ts';
import { createBuild } from './build.service.ts';
import { submitResults } from './results.service.ts';

async function openBuild(deps: TestDeps, project: Project, onSha: string, mergeBaseSha?: string) {
  const request = createBuildRequest(onSha, { mergeBaseSha: mergeBaseSha ?? null });
  return (await createBuild(deps, project, request)).build.id;
}

async function submit(deps: TestDeps, project: Project, buildId: string, results: StoryResult[]) {
  await markUploaded(deps.images, project.id, results);
  const { maxDiffPixels } = deps.config;
  await submitResults(deps, project, buildId, {
    durationMs: 1,
    skipped: [],
    maxDiffPixels,
    results,
  });
}

describe('submitResults of a story that failed', () => {
  it('keeps the baselines of the variants it could not be captured in', async () => {
    const deps = createTestDeps();
    const project = await deps.projects.create(newProject('res'));
    const first = await openBuild(deps, project, sha('a'));
    await submit(deps, project, first, [
      storyResult('s', { imageHash: imageHash('1') }),
      storyResult('s', { variant: 'dark', imageHash: imageHash('2') }),
      storyResult('gone', { imageHash: imageHash('3') }),
    ]);
    const noImage = { imageHash: null, width: null, height: null };
    const second = await openBuild(deps, project, sha('b'), sha('a'));
    await submit(deps, project, second, [
      storyResult('s', { ...noImage, state: 'error', error: 'timeout' }),
    ]);
    const third = await openBuild(deps, project, sha('c'), sha('b'));
    await submit(deps, project, third, [
      storyResult('s', { imageHash: imageHash('1') }),
      storyResult('s', { variant: 'dark', imageHash: imageHash('2') }),
    ]);

    expect(deps.builds.snapshots.get(second)).toMatchObject([
      { variant: 'default', state: 'error', baselineHash: imageHash('1') },
      { storyId: 'gone', state: 'removed' },
      {
        variant: 'dark',
        state: 'skipped',
        review: 'approved',
        error: 'timeout',
        baselineHash: imageHash('2'),
      },
    ]);
    expect(deps.builds.snapshots.get(third)).toMatchObject([
      { variant: 'default', state: 'unchanged' },
      { variant: 'dark', state: 'unchanged' },
    ]);
  });
});
