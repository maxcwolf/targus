import { describe, expect, it } from 'vitest';

import {
  createBuildRequest,
  imageHash,
  newProject,
  resultsRequest,
  sha,
  storyResult,
} from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { signInReviewer } from '../../test/support/in-memory-auth.ts';
import {
  asProject,
  createTestDeps,
  testConfig,
  type TestDeps,
} from '../../test/support/in-memory.ts';
import { publishRequest } from '../../test/support/storybook.ts';
import { sha256Hex } from '../lib/sha256.ts';
import type { Project } from '../ports/project-repository.ts';
import { createBuild, getBuild, listSnapshots } from './build.service.ts';
import { uploadFile } from './file.service.ts';
import { submitResults } from './results.service.ts';
import { deleteOldData } from './retention.service.ts';
import { approveAll } from './review.service.ts';
import { completeStorybook, publishStorybook } from './storybook.service.ts';

const day = 24 * 3_600_000;
const nothing = { builds: 0, images: 0, files: 0 };

async function setup(retentionDays: number | null = 90) {
  const github = createRecordingGitHub(['octocat']);
  const deps = createTestDeps({ github, config: { ...testConfig, retentionDays } });
  const project = await deps.projects.create(newProject('old', { installationId: 42 }));
  return { deps, project, reviewer: await signInReviewer(deps, 'octocat') };
}

/** Uploads an image as the CLI does, but for the bytes, which are the hash's first digit. */
async function upload(deps: TestDeps, project: Project, digit: string): Promise<string> {
  const hash = imageHash(digit);
  const at = deps.clock.now();
  await deps.imageStore.put(hash, new TextEncoder().encode(digit));
  await deps.images.record({ hash, sizeBytes: 1, width: 1, height: 1 }, at);
  await deps.images.recordUpload(project.id, hash, at);
  return hash;
}

const card = { storyId: 'card--plain', name: 'Plain' };

/** A run of the pull request, or of `main`, whose one story looks like the image `digit`. */
async function run(deps: TestDeps, project: Project, commit: string, digit: string, pr = true) {
  const imageOf = await upload(deps, project, digit);
  const onPull = { branch: 'feature', prNumber: 3, mergeBaseSha: sha('a') };
  const request = createBuildRequest(sha(commit), pr ? { ...onPull, trigger: 'pr' } : {});
  const { build, baselines } = await createBuild(deps, project, request);
  const baselineHash = baselines[0]?.imageHash ?? null;
  const measured = { state: 'unchanged', baselineHash, diffRatio: 0, diffPixels: 0 } as const;
  const result = storyResult(card.storyId, {
    ...card,
    imageHash: imageOf,
    ...(baselineHash === null ? {} : measured),
  });
  const results = resultsRequest([result]);
  const { summary } = await submitResults(deps, project, build.id, results);
  return { id: build.id, status: summary.status };
}

describe('deleteOldData of builds and images', () => {
  it('deletes unchanged stories of replaced builds, and the images only they showed', async () => {
    const { deps, project, reviewer } = await setup();
    const main = await run(deps, project, 'a', '1', false);
    const first = await run(deps, project, 'b', '2');
    deps.clock.advance(day);
    const newest = await run(deps, project, 'c', '3');
    expect([main.status, first.status, newest.status]).toEqual(['accepted', 'passed', 'passed']);
    const sameBuild = { kind: 'reviewer', reviewer } as const;

    deps.clock.advance(89 * day);
    expect(await deleteOldData(deps)).toEqual(nothing);
    deps.clock.advance(1);
    expect(await deleteOldData(deps)).toEqual({ ...nothing, builds: 1, images: 1 });
    expect(await deleteOldData(deps)).toEqual(nothing);

    expect([...deps.images.bytes.keys()]).toEqual([imageHash('1'), imageHash('3')]);
    expect((await listSnapshots(deps, sameBuild, first.id)).snapshots).toEqual([]);
    expect(await getBuild(deps, sameBuild, first.id)).toMatchObject({
      build: { prunedAt: deps.clock.now().toISOString() },
      summary: { status: 'passed' },
      counts: { unchanged: 1 },
    });
    expect((await listSnapshots(deps, sameBuild, newest.id)).snapshots).toHaveLength(1);
  });

  it('deletes them of the last build of an old pull request, which `main` then stands in for', async () => {
    const { deps, project } = await setup();
    const main = await run(deps, project, 'a', '1', false);
    await run(deps, project, 'b', '2');
    deps.clock.advance(91 * day);

    expect(await deleteOldData(deps)).toEqual({ ...nothing, builds: 1, images: 1 });

    const again = await run(deps, project, 'd', '1');
    expect(await getBuild(deps, asProject(project), again.id)).toMatchObject({
      build: { baselineBuildId: main.id },
      counts: { unchanged: 1 },
    });
  });
});

describe('deleteOldData of images nobody shows', () => {
  it('keeps an image that was approved, and takes one again that it deleted', async () => {
    const { deps, project, reviewer } = await setup();
    await run(deps, project, 'a', '1', false);
    const changed = await upload(deps, project, '4');
    const lost = await upload(deps, project, '5');
    const { build } = await createBuild(deps, project, createBuildRequest(sha('b')));
    const result = storyResult('new--story', { imageHash: changed });
    await submitResults(deps, project, build.id, resultsRequest([result]));
    await approveAll(deps, reviewer, build.id);
    deps.clock.advance(400 * day);

    expect(await deleteOldData(deps)).toMatchObject({ images: 1 });

    expect(await deps.imageStore.get(changed)).not.toBeNull();
    expect(await deps.imageStore.get(lost)).toBeNull();
    await upload(deps, project, '5');
    expect(await deps.imageStore.get(lost)).not.toBeNull();
  });

  it('forgets an image before its bytes, so that a failure loses no image that is known', async () => {
    const { deps, project } = await setup();
    const hash = await upload(deps, project, '1');
    deps.clock.advance(91 * day);
    const imageStore = { ...deps.imageStore, delete: () => Promise.reject(new Error('R2 down')) };

    await expect(deleteOldData({ ...deps, imageStore })).rejects.toThrow('R2 down');

    expect(await deps.images.missing([hash])).toEqual([hash]);
  });
});

/** Publishes a Storybook of one file on the branch, as the CLI does. */
async function publish(deps: TestDeps, project: Project, branch: string, text: string) {
  const request = await publishRequest({ 'index.html': text }, { branch });
  const { storybook } = await publishStorybook(deps, project, request);
  const hash = await sha256Hex(text);
  await uploadFile(deps, project, hash, new TextEncoder().encode(text));
  await completeStorybook(deps, project, storybook.id);
  return { id: storybook.id, hash };
}

describe('deleteOldData of Storybooks', () => {
  it('deletes old ones and the files only they had, but not what main shows', async () => {
    const { deps, project } = await setup();
    const main = await publish(deps, project, 'main', 'one');
    const branch = await publish(deps, project, 'feature', 'two');
    deps.clock.advance(91 * day);
    const recent = await publish(deps, project, 'feature', 'three');

    expect(await deleteOldData(deps)).toEqual({ ...nothing, files: 1 });

    expect(await deps.storybooks.findById(branch.id)).toBeNull();
    expect(await deps.fileStore.get(project.id, branch.hash)).toBeNull();
    for (const kept of [main, recent]) {
      expect(await deps.storybooks.findById(kept.id)).not.toBeNull();
      expect(await deps.fileStore.get(project.id, kept.hash)).not.toBeNull();
    }
  });

  it('leaves alone a file that was sent again today, for a build that will name it', async () => {
    const { deps, project } = await setup();
    const { hash } = await publish(deps, project, 'feature', 'two');
    deps.clock.advance(91 * day);
    const again = await uploadFile(deps, project, hash, new TextEncoder().encode('two'));

    expect(await deleteOldData(deps)).toEqual(nothing);

    expect(again.stored).toBe(false);
    expect(await deps.fileStore.get(project.id, hash)).not.toBeNull();
  });
});

describe('deleteOldData limits', () => {
  it('deletes nothing when everything is kept for ever', async () => {
    const { deps, project } = await setup(null);
    await upload(deps, project, '1');
    await publish(deps, project, 'feature', 'two');
    deps.clock.advance(4000 * day);

    expect(await deleteOldData(deps)).toEqual(nothing);
  });

  it('deletes at most 5,000 files, and the rest of a project when it next loses one', async () => {
    const { deps, project } = await setup();
    const other = await deps.projects.create(newProject('old-other'));
    for (const owner of [project, other]) await publish(deps, owner, 'feature', 'two');
    for (let index = 0; index < 5000; index += 1) {
      const file = { hash: String(index).padStart(64, '0'), sizeBytes: 1 };
      await deps.files.record(project.id, file, deps.clock.now());
    }
    deps.clock.advance(91 * day);

    expect(await deleteOldData(deps)).toMatchObject({ files: 5000 });
  });
});
