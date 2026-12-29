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
import { signInReviewer } from '../../test/support/in-memory-auth.ts';
import { markUploaded } from '../../test/support/in-memory-images.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { findBaseline } from './baseline.service.ts';
import { createBuild } from './build.service.ts';
import { submitResults } from './results.service.ts';
import { reviewSnapshots } from './review.service.ts';

// What `targus run --only-changed` asks before it captures, and what it then relies on (ADR 0064).

const red = imageHash('1');
const blue = imageHash('2');

async function setup() {
  const github = createRecordingGitHub(['octocat']);
  const deps = createTestDeps({ github });
  const project = await deps.projects.create(newProject('oc', { installationId: 7 }));
  github.nameAccounts(() => project.org.githubOrg);
  const publish = async (
    request: Parameters<typeof createBuild>[2],
    results: StoryResult[],
    skipped: SkippedStory[] = [],
  ) => {
    deps.clock.advance(1000);
    const { build } = await createBuild(deps, project, request);
    await markUploaded(deps.images, project.id, results);
    await submitResults(deps, project, build.id, resultsRequest(results, { skipped }));
    return build.id;
  };
  const review = async (buildId: string, storyId: string, decision: 'approve' | 'deny') => {
    const reviewer = await signInReviewer(deps, 'octocat');
    const snapshots = await deps.builds.listSnapshots(buildId);
    const snapshotIds = snapshots.filter((s) => s.storyId === storyId).map(({ id }) => id);
    await reviewSnapshots(deps, reviewer, buildId, { decision, snapshotIds });
  };
  return { deps, project, publish, review };
}

const onMain = createBuildRequest(sha('a'));
const pullRequest = prBuildRequest(sha('b'), { mergeBaseSha: sha('a') });

const byStory = (stories: readonly { storyId: string; carriesOver: boolean }[] = []) =>
  Object.fromEntries(stories.map(({ storyId, carriesOver }) => [storyId, carriesOver]));

describe('findBaseline', () => {
  it('names the build createBuild would take, and stores nothing', async () => {
    const { deps, project, publish } = await setup();
    expect(await findBaseline(deps, project, pullRequest)).toEqual({ baseline: null });
    const main = await publish(onMain, [storyResult('button')]);
    await deps.builds.setModulesHash(main, 'a list');

    expect(await findBaseline(deps, project, pullRequest)).toEqual({
      baseline: {
        id: main,
        number: 1,
        sha: sha('a'),
        device: 'iPhone 17',
        runtime: null,
        hasModules: true,
        partial: false,
        stories: [{ storyId: 'button', variant: 'default', carriesOver: true }],
      },
    });
    expect(deps.builds.builds).toHaveLength(1);
    expect((await createBuild(deps, project, pullRequest)).baselineBuildId).toBe(main);
  });

  it('says which stories a run may leave out, and leaves the removed ones away', async () => {
    const { deps, project, publish } = await setup();
    const kept = ['same', 'moved', 'broken', 'gone'].map((id) => storyResult(id));
    await publish(onMain, kept);
    const none = { imageHash: null, width: null, height: null };
    const against = { baselineHash: red };
    await publish(createBuildRequest(sha('c'), { mergeBaseSha: sha('a') }), [
      storyResult('same', { ...against, state: 'unchanged' }),
      storyResult('moved', { ...against, imageHash: blue, state: 'changed' }),
      storyResult('broken', { ...against, ...none, state: 'error', error: 'boom' }),
    ]);

    const { baseline } = await findBaseline(deps, project, {
      ...pullRequest,
      mergeBaseSha: sha('c'),
    });

    expect(baseline).toMatchObject({ number: 2, hasModules: false });
    expect(byStory(baseline?.stories)).toEqual({ same: true, moved: false, broken: false });
  });
});

describe('createBuild with the baseline a run was compared with', () => {
  it('takes that one though the default branch has a newer build', async () => {
    const { deps, project, publish } = await setup();
    const planned = await publish(onMain, [storyResult('button')]);
    const newer = await publish(onMain, [storyResult('button', { state: 'unchanged' })]);

    const unplanned = await createBuild(deps, project, pullRequest);
    const created = await createBuild(deps, project, { ...pullRequest, baselineBuildId: planned });

    expect(unplanned.baselineBuildId).toBe(newer);
    expect(created).toMatchObject({ baselineBuildId: planned, baselineBuild: { number: 1 } });
  });

  it('takes an earlier build of its own branch', async () => {
    const { deps, project, publish } = await setup();
    await publish(onMain, [storyResult('button')]);
    const own = await publish(pullRequest, [
      storyResult('button', { state: 'unchanged', baselineHash: red }),
    ]);

    const created = await createBuild(deps, project, {
      ...prBuildRequest(sha('c')),
      baselineBuildId: own,
    });

    expect(created.baselineBuildId).toBe(own);
  });

  it.each([
    ['another platform', { platform: 'web' as const }],
    ['another target', { target: 'dark' }],
    ['another line of history', { mergeBaseSha: sha('e') }],
  ])('refuses a build of %s', async (_name, change) => {
    const { deps, project, publish } = await setup();
    const planned = await publish(onMain, [storyResult('button')]);

    await expect(
      createBuild(deps, project, { ...pullRequest, ...change, baselineBuildId: planned }),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(deps.builds.builds).toHaveLength(1);
  });

  it('refuses a build that cannot be a baseline, and one of another project', async () => {
    const { deps, project, publish } = await setup();
    const { build: open } = await createBuild(deps, project, onMain);
    const done = await publish(onMain, [storyResult('button')]);
    const other = await deps.projects.create(newProject('other'));
    const naming = (baselineBuildId: string) => ({ ...pullRequest, baselineBuildId });

    await expect(createBuild(deps, project, naming(open.id))).rejects.toThrow(/run `targus run`/);
    await expect(createBuild(deps, other, naming(done))).rejects.toMatchObject({
      code: 'conflict',
    });
  });
});

const button = { storyId: 'button', reason: 'unaffected' } as const;

describe('submitResults with stories left out as not affected', () => {
  it('stores them with their image, in a build that is whole', async () => {
    const { deps, publish } = await setup();
    await publish(onMain, [storyResult('button'), storyResult('card')]);

    const id = await publish(
      pullRequest,
      [storyResult('card', { state: 'unchanged', baselineHash: red })],
      [button],
    );

    expect(await deps.builds.findAnyById(id)).toMatchObject({ partial: false, status: 'passed' });
    expect((await deps.builds.listSnapshots(id))[0]).toMatchObject({
      storyId: 'button',
      state: 'skipped',
      skipReason: 'unaffected',
      baselineHash: red,
    });
  });

  it('refuses one whose image a review took back during the run', async () => {
    const { publish, review } = await setup();
    const main = await publish(onMain, [storyResult('button'), storyResult('card')]);
    await review(main, 'button', 'deny');

    await expect(publish(pullRequest, [], [button])).rejects.toThrow(
      /button was left out as not affected, but its baseline is not accepted.*again/,
    );
  });

  it('refuses one that the baseline does not have, or has in a variant that waits', async () => {
    const { publish } = await setup();
    await expect(publish(pullRequest, [], [button])).rejects.toMatchObject({ code: 'conflict' });
    await publish(onMain, [storyResult('button'), storyResult('button', { variant: 'dark' })]);
    const large = { imageHash: blue, state: 'changed', baselineHash: red } as const;
    await publish({ ...pullRequest, sha: sha('c'), prNumber: null, branch: 'main' }, [
      storyResult('button', { state: 'unchanged', baselineHash: red }),
      storyResult('button', { variant: 'dark', ...large }),
    ]);

    await expect(
      publish({ ...pullRequest, mergeBaseSha: sha('c') }, [], [button]),
    ).rejects.toMatchObject({ code: 'conflict' });
  });
});
