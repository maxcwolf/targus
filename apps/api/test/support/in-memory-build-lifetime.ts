import { canBeBaseline, type Build } from '@targus/core';

import {
  keptDefaultBranchCommits,
  openedFirst,
  type ApiBuildRepository,
  type BuildRecord,
  type PruneRequest,
  type SnapshotRecord,
} from '../../src/ports/build-repository.ts';
import type { ProjectRepository } from '../../src/ports/project-repository.ts';
import { uniqueViolation } from './d1-semantics.ts';
import type { InMemoryApprovals } from './in-memory-approvals.ts';
import type { Patch } from './in-memory-reviews.ts';

// How a build of the in-memory double ends: with its results, abandoned, and one day pruned.

/** What this half shares with the rest of the builds double. */
interface LifetimeState {
  readonly builds: readonly BuildRecord[];
  readonly snapshots: Map<string, SnapshotRecord[]>;
  readonly patch: Patch;
  readonly projects: Pick<ProjectRepository, 'findById'>;
  readonly approvals: InMemoryApprovals;
}

/** As the guard of the D1 batch: no results yet, whether or not the build was given up on. */
const awaitsResults = ({ status, abandonedAt }: BuildRecord): boolean =>
  status === 'in_progress' || abandonedAt !== null;

/**
 * What D1 would reject in `records` for `buildId`, if anything: a story and variant twice
 * (`snapshots_build_story_variant_unique`), or a snapshot id twice or already used by another
 * build's snapshot (the primary key). The build's own snapshots are cleared first, as in D1.
 */
function rejectedSnapshot(
  snapshots: ReadonlyMap<string, readonly SnapshotRecord[]>,
  buildId: string,
  records: readonly SnapshotRecord[],
): string | null {
  const stories = new Set(records.map((record) => `${record.storyId}\u0000${record.variant}`));
  if (stories.size !== records.length) return 'snapshots.build_id, snapshots.story_id, ...';
  const others = [...snapshots].filter(([id]) => id !== buildId).flatMap(([, stored]) => stored);
  const ids = new Set([...records, ...others].map((record) => record.id));
  return ids.size === records.length + others.length ? null : 'snapshots.id';
}

/** As the insert in D1's batch: the new stories somebody signed for, under their snapshots' ids. */
function approveFirstStories(
  approvals: InMemoryApprovals,
  projectId: string,
  records: readonly SnapshotRecord[],
): void {
  for (const { id, state, storyId, variant, imageHash, reviewedBy, reviewedAt } of records) {
    if (state !== 'new' || imageHash === null || reviewedBy === null || reviewedAt === null) {
      continue;
    }
    const pair = { projectId, storyId, variant, fromHash: null, toHash: imageHash };
    approvals.record(id, { ...pair, approvedBy: reviewedBy, approvedAt: reviewedAt });
  }
}

const sameLine = (a: Build, b: Build): boolean =>
  a.projectId === b.projectId &&
  a.branch === b.branch &&
  a.prNumber === b.prNumber &&
  a.platform === b.platform &&
  a.target === b.target;

/** How many commits were first built after `old` on its line and can be a baseline. */
function laterCommits(builds: readonly BuildRecord[], old: BuildRecord): number {
  const line = builds.filter((build) => sameLine(build, old));
  const builtBefore = new Set(line.filter((b) => b.number <= old.number).map((b) => b.sha));
  const later = line.filter((b) => canBeBaseline(b) && !builtBefore.has(b.sha));
  return new Set(later.map((b) => b.sha)).size;
}

/** Whether the line of `old` was last built long ago, and the default branch has a baseline for it. */
function isFinished(
  builds: readonly BuildRecord[],
  old: BuildRecord,
  defaultBranch: string | undefined,
  isOld: (build: BuildRecord) => boolean,
): boolean {
  const onMain = { ...old, branch: defaultBranch ?? '', prNumber: null };
  return (
    !sameLine(old, onMain) &&
    builds.filter((build) => sameLine(build, old)).every(isOld) &&
    builds.some((build) => sameLine(build, onMain) && canBeBaseline(build))
  );
}

/** As the condition of the prune query. */
function isPrunable(
  builds: readonly BuildRecord[],
  old: BuildRecord,
  defaultBranch: string | undefined,
  createdBefore: Date,
): boolean {
  const isOld = (build: BuildRecord) => Date.parse(build.createdAt) < createdBefore.getTime();
  const isDecided = ['passed', 'denied', 'failed'].includes(old.status);
  if (!isOld(old) || !isDecided || old.tally.pendingCount > 0) return false;
  if (old.prunedAt !== null || old.abandonedAt !== null) return false;
  if (builds.some((build) => build.baselineBuildId === old.id && !isOld(build))) return false;
  if (isFinished(builds, old, defaultBranch, isOld)) {
    return builds.some((build) => sameLine(build, old) && canBeBaseline(build));
  }
  const isDefault = old.prNumber === null && old.branch === defaultBranch;
  return laterCommits(builds, old) >= (isDefault ? keptDefaultBranchCommits : 1);
}

async function prune(
  { builds, snapshots, patch, projects }: LifetimeState,
  { createdBefore, maxSnapshots }: PruneRequest,
  at: Date,
): Promise<string[]> {
  const branches = new Map<string, string | undefined>();
  for (const { projectId } of builds) {
    branches.set(projectId, (await projects.findById(projectId))?.defaultBranch);
  }
  const prunable = builds
    .filter((old) => isPrunable(builds, old, branches.get(old.projectId), createdBefore))
    .sort(openedFirst);
  const pruned: string[] = [];
  let total = 0;
  for (const { id, projectId, tally } of prunable) {
    if (total >= maxSnapshots) break;
    total += tally.counts.unchanged + tally.counts.skipped;
    patch(id, { prunedAt: at.toISOString(), storiesHash: null, modulesHash: null });
    const kept = (snapshots.get(id) ?? []).filter(
      ({ state }) => state !== 'unchanged' && state !== 'skipped',
    );
    snapshots.set(id, kept);
    pruned.push(projectId);
  }
  return pruned;
}

export function buildLifetime(
  state: LifetimeState,
): Pick<ApiBuildRepository, 'completeWithResults' | 'findResultsDigest' | 'abandon' | 'prune'> {
  const { builds, snapshots, patch, approvals } = state;
  const digests = new Map<string, string>();
  return {
    completeWithResults(buildId, records, completion) {
      const { completedAt, resultsDigest, checkDueAt, ...completed } = completion;
      const build = builds.find((b) => b.id === buildId);
      if (build === undefined || !awaitsResults(build)) return Promise.resolve(false);
      // Checked before anything changes, so a rejected write leaves no trace, as in D1.
      const rejected = rejectedSnapshot(snapshots, buildId, records);
      if (rejected !== null) return uniqueViolation(rejected);
      snapshots.set(
        buildId,
        records.map((record) => ({ ...record, buildId })),
      );
      if (completed.firstBuild) approveFirstStories(approvals, build.projectId, records);
      patch(buildId, {
        ...completed,
        completedAt: completedAt.toISOString(),
        checkDueAt: checkDueAt?.toISOString() ?? null,
        abandonedAt: null,
        checkRunId: null,
      });
      digests.set(buildId, resultsDigest);
      return Promise.resolve(true);
    },
    findResultsDigest: (buildId) => Promise.resolve(digests.get(buildId) ?? null),
    abandon(openedBefore, at, limit) {
      const dead = builds
        .filter(
          (b) => b.status === 'in_progress' && Date.parse(b.createdAt) < openedBefore.getTime(),
        )
        .sort(openedFirst)
        .slice(0, limit)
        .map((b) => b.id);
      const closedAt = at.toISOString();
      for (const id of dead) {
        patch(id, { status: 'failed', abandonedAt: closedAt, checkDueAt: closedAt });
      }
      return Promise.resolve(dead.flatMap((id) => builds.filter((b) => b.id === id)));
    },
    prune: (request, at) => prune(state, request, at),
  };
}
