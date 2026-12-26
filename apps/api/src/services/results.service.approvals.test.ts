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
import { createTestDeps, type TestDeps } from '../../test/support/in-memory.ts';
import type { Project } from '../ports/project-repository.ts';
import { createBuild } from './build.service.ts';
import type { ServiceDeps } from './deps.ts';
import { submitResults } from './results.service.ts';

// What an approval covers when results arrive: the exact change, or one the CLI found to look the
// same (ADR 0056), including an approval given at the very moment the results are stored.

const [accepted, approved, almost, other] = ['1', '2', '3', '4'].map(imageHash) as [
  string,
  string,
  string,
  string,
];

/** Approve story `s` moving from one image to another, which another build uploaded. */
async function approve(deps: TestDeps, project: Project, fromHash: string, toHash: string) {
  await deps.images.recordUpload(project.id, toHash, deps.clock.now());
  await deps.approvals.create(`approval-${toHash}`, {
    projectId: project.id,
    storyId: 's',
    variant: 'default',
    fromHash,
    toHash,
    approvedBy: 'octocat',
    approvedAt: deps.clock.now().toISOString(),
  });
}

/** Story `s` as a capture the CLI diffed against `from`. */
const changed = (capture: string, from: string, overrides: Partial<StoryResult> = {}) =>
  storyResult('s', {
    state: 'changed',
    imageHash: capture,
    baselineHash: from,
    diffPixels: 5000,
    diffRatio: 0.1,
    ...overrides,
  });

/** A project whose first build accepted `s` as `accepted`, and how to publish a PR build. */
async function setup() {
  const github = createRecordingGitHub();
  const deps = createTestDeps({ github });
  const project = await deps.projects.create(newProject('appr', { installationId: 42 }));
  const main = await createBuild(deps, project, createBuildRequest(sha('a')));
  const first = [storyResult('s', { imageHash: accepted })];
  await markUploaded(deps.images, project.id, first);
  await submitResults(deps, project, main.build.id, resultsRequest(first));
  const publish = async (result: StoryResult, using: ServiceDeps = deps) => {
    const request = prBuildRequest(sha('b'), { mergeBaseSha: sha('a') });
    const { build } = await createBuild(deps, project, request);
    await markUploaded(deps.images, project.id, [result]);
    const response = await submitResults(using, project, build.id, resultsRequest([result]));
    return { response, snapshot: deps.builds.snapshots.get(build.id)?.[0] };
  };
  return { deps, github, project, publish };
}

describe('an approval given while the results are stored', () => {
  it('counts for the build, which did not see it and which its review did not see', async () => {
    const { deps, github, project, publish } = await setup();
    let reads = 0;
    const racing: ServiceDeps = {
      ...deps,
      approvals: {
        ...deps.approvals,
        async listFrom(projectId, changes) {
          const read = await deps.approvals.listFrom(projectId, changes);
          reads += 1;
          // A reviewer approves the same change on another build right after the first read.
          if (reads === 1) await approve(deps, project, accepted, approved);
          return read;
        },
      },
    };

    const { response, snapshot } = await publish(changed(approved, accepted), racing);

    expect(response.summary).toMatchObject({ status: 'accepted', pendingCount: 0 });
    expect(snapshot).toMatchObject({ state: 'changed', review: 'approved', reviewedBy: null });
    expect(deps.builds.builds[1]).toMatchObject({ status: 'accepted', tally: { pendingCount: 0 } });
    expect(github.creates.at(-1)?.state.summary).toBe('All visual changes approved');
  });

  it('leaves a build alone whose changes nobody approved', async () => {
    const { deps, publish } = await setup();

    const { response } = await publish(changed(approved, accepted));

    expect(response.summary).toMatchObject({ status: 'pending', pendingCount: 1 });
    expect(deps.builds.versions.get(deps.builds.builds[1]?.id ?? '')).toBeUndefined();
  });
});

describe('a capture that looks like an approved image', () => {
  it('is approved when that approval stands', async () => {
    const { deps, project, publish } = await setup();
    await approve(deps, project, accepted, approved);

    const { response, snapshot } = await publish(
      changed(almost, accepted, { matchedApprovalHash: approved }),
    );

    expect(response.summary.status).toBe('accepted');
    expect(snapshot).toMatchObject({ state: 'changed', review: 'approved', imageHash: almost });
  });

  it('waits for a review when it was not approved from this baseline', async () => {
    const { deps, project, publish } = await setup();
    await approve(deps, project, other, approved);

    const { snapshot } = await publish(
      changed(almost, accepted, { matchedApprovalHash: approved }),
    );

    expect(snapshot).toMatchObject({ state: 'changed', review: 'pending' });
  });

  it('is refused when the image named is not of this project', async () => {
    const { publish } = await setup();

    await expect(
      publish(changed(almost, accepted, { matchedApprovalHash: other })),
    ).rejects.toMatchObject({ code: 'bad_request' });
  });
});

describe('an unstable capture of an approved image', () => {
  const moving = { state: 'unstable', matchedApprovalHash: approved, diffPixels: 0 } as const;

  it('keeps the approved image as the one to compare the next build with', async () => {
    const { deps, project, publish } = await setup();
    await approve(deps, project, accepted, approved);

    const { snapshot } = await publish(changed(almost, approved, { ...moving, diffRatio: 0 }));

    expect(snapshot).toMatchObject({
      state: 'unstable',
      review: 'approved',
      baselineHash: approved,
      diffPixels: 0,
    });
  });

  it('is a change like any other when that approval was withdrawn during the run', async () => {
    const { deps, project, publish } = await setup();
    await markUploaded(deps.images, project.id, [changed(approved, accepted)]);

    const { snapshot } = await publish(changed(almost, approved, { ...moving, diffRatio: 0 }));

    expect(snapshot).toMatchObject({
      state: 'changed',
      review: 'pending',
      baselineHash: accepted,
      diffPixels: null,
    });
    expect(deps.log.warnings).toMatchObject([{ event: 'baseline_moved', stories: 1 }]);
  });
});
