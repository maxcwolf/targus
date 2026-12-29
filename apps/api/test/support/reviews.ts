import { buildStatusFromTally, tallySnapshots, type NewBuild } from '@targus/core';

import type { SnapshotRecord } from '../../src/ports/build-repository.ts';
import type { Project } from '../../src/ports/project-repository.ts';
import { imageHash, newBuild, newProject, snapshotRecord } from './fixtures.ts';
import { createRecordingGitHub, type RecordingGitHub } from './github-recorder.ts';
import { signInReviewer } from './in-memory-auth.ts';
import { completion, createTestDeps, type TestDeps } from './in-memory.ts';

// Builds with results to review, stored directly: for tests of what a review does, whose builds need
// not come from the CLI.

/** A project under review by `octocat` and `hubot`. */
export async function reviewedProject(
  key: string,
  github: RecordingGitHub = createRecordingGitHub(['octocat', 'hubot']),
) {
  const deps = createTestDeps({ github });
  const project = await deps.projects.create(newProject(key, { installationId: 42 }));
  return {
    deps,
    github,
    project,
    octocat: await signInReviewer(deps, 'octocat'),
    hubot: await signInReviewer(deps, 'hubot'),
  };
}

/** Story `storyId`, changed from image 1 to image `to`, waiting for a review. */
export function changed(storyId: string, to: string): Partial<SnapshotRecord> {
  return { storyId, state: 'changed', baselineHash: imageHash('1'), imageHash: imageHash(to) };
}

/**
 * A completed build `id` of pull request 7, compared with `main`, whose snapshots get the ids
 * `<id>-<story>` and whose check GitHub shows.
 */
export async function reviewableBuild(
  deps: TestDeps,
  project: Project,
  id: string,
  snapshots: readonly Partial<SnapshotRecord>[],
  overrides: Partial<NewBuild> = {},
): Promise<void> {
  const pr = { branch: 'feature', prNumber: 7, sha: id.padEnd(40, 'f') };
  const createdAt = deps.clock.now().toISOString();
  await deps.builds.create(newBuild(id, project.id, { ...pr, createdAt, ...overrides }));
  const stored = snapshots.map((snapshot) =>
    snapshotRecord(`${id}-${String(snapshot.storyId)}`, id, snapshot),
  );
  const tally = tallySnapshots(stored);
  await deps.builds.completeWithResults(id, stored, {
    ...completion(buildStatusFromTally(tally).status, deps.clock.now()),
    tally,
  });
  await deps.builds.setCheckRunId(id, 800);
}

/** The review of every snapshot of a build, by snapshot id. */
export async function reviewsOf(
  deps: TestDeps,
  buildId: string,
): Promise<Record<string, SnapshotRecord['review']>> {
  const snapshots = await deps.builds.listSnapshots(buildId);
  return Object.fromEntries(snapshots.map(({ id, review }) => [id, review]));
}
