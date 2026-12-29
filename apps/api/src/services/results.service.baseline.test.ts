import { emptyTally, type StoryResult } from '@targus/core';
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

// The baseline the CLI diffed against is pinned in each result (ADR 0032). A reviewer can deny
// a story on the baseline build while a run is open, which moves that story's baseline; the
// stored snapshot is then classified against the moved baseline, without the CLI's diff.

const before = imageHash('1');
const approved = imageHash('2');
const other = imageHash('3');
const diff = imageHash('d');

async function submit(deps: TestDeps, project: Project, buildId: string, result: StoryResult) {
  const body = {
    durationMs: 1,
    skipped: [],
    maxDiffPixels: deps.config.maxDiffPixels,
    results: [result],
  };
  await markUploaded(deps.images, project.id, body.results);
  return submitResults(deps, project, buildId, body);
}

/** Approve or deny every snapshot of `buildId`, as a reviewer would, at its current version. */
async function decide(deps: TestDeps, buildId: string, review: 'approved' | 'denied') {
  const { version, snapshots } = await deps.builds.readForReview(buildId);
  const committed = await deps.builds.commitReview(buildId, version, {
    snapshotIds: snapshots.map((snapshot) => snapshot.id),
    review,
    reviewedBy: 'octocat',
    reviewedAt: deps.clock.now(),
    status: review === 'approved' ? 'accepted' : 'denied',
    tally: emptyTally,
    approvals: { record: [], withdraw: [] },
    checkDueAt: null,
  });
  expect(committed).toBe(true);
}

/** Story `s` as the CLI reports it: `capture`, diffed against the `offered` baseline. */
function cli(capture: string, offered: string, diffRatio: number, diffHash: string | null = null) {
  const diffPixels = Math.round(diffRatio * 1179 * 2556);
  const pinned = { baselineHash: offered, diffRatio, diffPixels };
  return storyResult('s', { imageHash: capture, ...pinned, diffHash });
}

/**
 * Build 1 on sha a accepts story `s` as `before`; build 2 on sha b accepts the change to
 * `approved`; build 3 on sha c opens against build 2, so it is offered `approved`.
 */
async function setup() {
  const deps = createTestDeps();
  const project = await deps.projects.create(newProject('pin'));
  const open = async (on: string, mergeBase: string | null) =>
    createBuild(deps, project, createBuildRequest(sha(on), { mergeBaseSha: mergeBase }));
  const first = (await open('a', null)).build.id;
  await submit(deps, project, first, storyResult('s', { imageHash: before }));
  await decide(deps, first, 'approved');
  const second = (await open('b', sha('a'))).build.id;
  await submit(deps, project, second, cli(approved, before, 0.2));
  await decide(deps, second, 'approved');
  const third = await open('c', sha('b'));
  const stored = () => deps.builds.snapshots.get(third.build.id);
  return { deps, project, baselineBuildId: second, third, buildId: third.build.id, stored };
}

describe('a baseline that did not move', () => {
  it('is the baseline createBuild offered', async () => {
    const { third, baselineBuildId } = await setup();

    expect(third.baselineBuildId).toBe(baselineBuildId);
    expect(third.baselines).toEqual([{ storyId: 's', variant: 'default', imageHash: approved }]);
  });

  it('keeps the CLI diff', async () => {
    const { deps, project, buildId, stored } = await setup();

    await submit(deps, project, buildId, cli(other, approved, 0.3, diff));

    expect(stored()).toMatchObject([
      { baselineHash: approved, state: 'changed', diffRatio: 0.3, diffHash: diff },
    ]);
    expect(deps.log.warnings).toEqual([]);
  });

  it('keeps the CLI diff when the baseline was denied and approved again before submit', async () => {
    const { deps, project, baselineBuildId, buildId, stored } = await setup();
    await decide(deps, baselineBuildId, 'denied');
    await decide(deps, baselineBuildId, 'approved');

    await submit(deps, project, buildId, cli(approved, approved, 0));

    expect(stored()).toMatchObject([{ baselineHash: approved, state: 'unchanged', diffRatio: 0 }]);
    expect(deps.log.warnings).toEqual([]);
  });
});

describe('a baseline denied while the run is open', () => {
  it('stores a capture of the denied change as changed, not unchanged', async () => {
    const { deps, project, baselineBuildId, buildId, stored } = await setup();
    await decide(deps, baselineBuildId, 'denied');

    // The CLI saw the same hash as the offered baseline and measured 0.
    await submit(deps, project, buildId, cli(approved, approved, 0));

    expect(stored()).toMatchObject([
      {
        baselineHash: before,
        state: 'changed',
        review: 'pending',
        diffRatio: null,
        diffHash: null,
      },
    ]);
    expect(deps.log.warnings).toEqual([{ event: 'baseline_moved', buildId, stories: 1 }]);
    expect((await deps.builds.findById(project.id, buildId))?.status).toBe('pending');
  });

  it('drops a diff of another image, though it is within the limit, instead of storing unchanged', async () => {
    const { deps, project, baselineBuildId, buildId, stored } = await setup();
    await decide(deps, baselineBuildId, 'denied');

    await submit(deps, project, buildId, cli(other, approved, 0.000001, diff));

    expect(stored()).toMatchObject([
      { baselineHash: before, state: 'changed', diffRatio: null, diffHash: null },
    ]);
  });

  it('stores a capture of the moved-to baseline as unchanged with ratio 0', async () => {
    const { deps, project, baselineBuildId, buildId, stored } = await setup();
    await decide(deps, baselineBuildId, 'denied');

    await submit(deps, project, buildId, cli(before, approved, 0.2, diff));

    expect(stored()).toMatchObject([
      {
        baselineHash: before,
        state: 'unchanged',
        review: 'approved',
        diffRatio: 0,
        diffHash: null,
      },
    ]);
  });
});

describe('the diff measurement of a result', () => {
  const measurement = {
    diffPixels: 42,
    diffThreshold: 0.2,
    diffIncludeAntiAliasing: true,
    ignoredRegions: [{ x: 0, y: 2454, width: 1179, height: 102 }],
    clipped: { reason: 'limit', hidden: 3000 } as const,
  };

  it('is stored with the snapshot', async () => {
    const { deps, project, buildId, stored } = await setup();

    await submit(deps, project, buildId, { ...cli(other, approved, 0.02, diff), ...measurement });

    expect(stored()?.[0]).toMatchObject({ state: 'changed', ...measurement });
  });

  it('loses its pixel count, not how the story is diffed, when the baseline moved', async () => {
    const { deps, project, baselineBuildId, buildId, stored } = await setup();
    await decide(deps, baselineBuildId, 'denied');

    await submit(deps, project, buildId, { ...cli(other, approved, 0.02, diff), ...measurement });

    expect(stored()?.[0]).toMatchObject({ ...measurement, diffPixels: null, diffRatio: null });
  });
});

describe('what the image of a story leaves out', () => {
  const clipped = { reason: 'limit', hidden: 3000 } as const;

  /** A build on sha `on`, on top of the one on sha `base`, that leaves story `s` out. */
  async function leaveOut(deps: TestDeps, project: Project, on: string, base: string) {
    const request = createBuildRequest(sha(on), { mergeBaseSha: sha(base) });
    const { build } = await createBuild(deps, project, request);
    const maxDiffPixels = deps.config.maxDiffPixels;
    const skipped = [{ storyId: 's', reason: 'filter' as const }];
    await submitResults(deps, project, build.id, {
      durationMs: 1,
      skipped,
      maxDiffPixels,
      results: [],
    });
    return deps.builds.snapshots.get(build.id);
  }

  it('is still said by builds that leave the story out, and show the image it has', async () => {
    const { deps, project, buildId } = await setup();
    await submit(deps, project, buildId, { ...cli(approved, approved, 0), clipped });

    const left = [{ state: 'skipped', baselineHash: approved, clipped }];
    expect(await leaveOut(deps, project, 'd', 'c')).toMatchObject(left);
    expect(await leaveOut(deps, project, 'e', 'd')).toMatchObject(left);
  });

  it('is not said of the baseline when it was said of an unstable image', async () => {
    const { deps, project, buildId } = await setup();
    const unstable = { ...cli(other, approved, 0.02, diff), state: 'unstable' as const };
    await submit(deps, project, buildId, { ...unstable, clipped });

    expect(await leaveOut(deps, project, 'd', 'c')).toMatchObject([
      { state: 'skipped', baselineHash: approved, clipped: null },
    ]);
  });
});
