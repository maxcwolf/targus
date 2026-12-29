import { holdsBack, type SkippedStory, type SubmitResultsRequest } from '@targus/core';

import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import { isSameCapture } from '../ports/newest-per-device.ts';
import { awaitsResults } from './build-lifetime.ts';
import type { ServiceDeps } from './deps.ts';

// A run may leave stories out, with `--filter` for one. Its build becomes the newest of the commit or
// the branch and decides the check, so what waited for a review in the build before must wait in it
// too, or leaving out a story that was denied would turn the check green (ADR 0056).

/** A story the run left out that the build before still waits for, and why it was left out. */
export interface WaitingStory {
  readonly snapshot: SnapshotRecord;
  readonly reason: SkippedStory['reason'];
}

/** How many builds of the branch are looked at for the one before: another device may have more. */
const searchedBuilds = 20;

/**
 * The last build with results before `build` of the same capture: of its commit, or else of its branch
 * or pull request. When that one left stories out itself, it has what waited before it.
 */
async function buildBefore(
  { builds }: Pick<ServiceDeps, 'builds'>,
  build: BuildRecord,
): Promise<BuildRecord | undefined> {
  const { projectId, sha, branch, platform, target, prNumber } = build;
  const isBefore = (other: BuildRecord) =>
    other.number < build.number && !awaitsResults(other) && isSameCapture(other, build);
  const ofCommit = (await builds.listNewestForSha(projectId, build, sha)).find(isBefore);
  if (ofCommit !== undefined) return ofCommit;
  const options = { pullRequests: true, limit: searchedBuilds };
  const scope = { branch, platform, target };
  const ofBranch = await builds.listCompletedOnBranch(projectId, scope, options);
  return ofBranch.find((other) => other.prNumber === prNumber && isBefore(other));
}

/**
 * What the build before `build` waits for among the stories this run left out. A story that the commit
 * cannot have changed from its baseline does not wait, whatever was captured before: that baseline is
 * accepted. Nor does one that a new commit marks to be left out. A filter says nothing about the code.
 */
export async function stillWaiting(
  deps: Pick<ServiceDeps, 'builds'>,
  build: BuildRecord,
  { skipped }: Pick<SubmitResultsRequest, 'skipped'>,
): Promise<WaitingStory[]> {
  if (skipped.length === 0) return [];
  const before = await buildBefore(deps, build);
  if (before === undefined) return [];
  const isSameCommit = before.sha === build.sha;
  const left = skipped.filter(
    ({ reason }) => reason === 'filter' || (isSameCommit && reason === 'parameter'),
  );
  const reasons = new Map(left.map(({ storyId, reason }) => [storyId, reason]));
  return (await deps.builds.listSnapshots(before.id)).flatMap((snapshot) => {
    const reason = reasons.get(snapshot.storyId);
    return reason === undefined || !holdsBack(snapshot) ? [] : [{ snapshot, reason }];
  });
}

/**
 * The story as the new build shows it: as it was captured last, compared with `baselineHash`, and
 * waiting, as if it had been captured again. Null when what waited has become the baseline.
 */
export function waitingRecord(
  { snapshot, reason }: WaitingStory,
  baselineHash: string | null,
): SnapshotRecord | null {
  const isError = snapshot.state === 'error';
  if (!isError && snapshot.imageHash === baselineHash) return null;
  const compared = baselineHash === null ? 'new' : 'changed';
  // A diff with another image than the baseline says nothing (ADR 0032).
  const notMeasured = { diffHash: null, diffRatio: null, diffPixels: null };
  return {
    ...snapshot,
    ...(snapshot.baselineHash === baselineHash ? {} : notMeasured),
    baselineHash,
    state: isError ? 'error' : compared,
    review: 'pending',
    reviewedBy: null,
    reviewedAt: null,
    skipReason: reason,
  };
}
