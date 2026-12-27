import type { NewBuild, SnapshotTally } from '@targus/core';

import type { BuildRecord, SnapshotRecord, StoryHistoryRecord } from '../ports/build-repository.ts';
import {
  decodeClipped,
  decodeIgnoredRegions,
  encodeClipped,
  encodeIgnoredRegions,
} from '../ports/snapshot-json.ts';
import type { builds, snapshots } from './schema.ts';

// Row mappings of `builds` and `snapshots`. They mirror the D1 adapter's; the build contract
// suites hold the two to the same records.

type StoredSnapshot = typeof snapshots.$inferSelect;
type BuildRow = typeof builds.$inferSelect;

/** The tally as the `builds` count columns. */
export function tallyColumns(tally: SnapshotTally) {
  return {
    pendingCount: tally.pendingCount,
    deniedCount: tally.deniedCount,
    unchangedCount: tally.counts.unchanged,
    changedCount: tally.counts.changed,
    newCount: tally.counts.new,
    removedCount: tally.counts.removed,
    unstableCount: tally.counts.unstable,
    errorCount: tally.counts.error,
    skippedCount: tally.counts.skipped,
    quarantinedCount: tally.counts.quarantined,
    removalsToConfirm: tally.removalsToConfirm,
  };
}

function toTally(row: BuildRow): SnapshotTally {
  return {
    counts: {
      unchanged: row.unchangedCount,
      changed: row.changedCount,
      new: row.newCount,
      removed: row.removedCount,
      unstable: row.unstableCount,
      error: row.errorCount,
      skipped: row.skippedCount,
      quarantined: row.quarantinedCount,
    },
    pendingCount: row.pendingCount,
    deniedCount: row.deniedCount,
    removalsToConfirm: row.removalsToConfirm,
  };
}

/**
 * A claim on creating a build's check run, as stored in `check_run_id`: minus the claim's time
 * in ms. Real check run ids are positive, so a claim is told apart by its sign and its age by
 * its value, without a column of its own; `toBuildRecord` reads it as no check run.
 */
export function checkRunClaim(claimedAt: Date): number {
  return -claimedAt.getTime();
}

/** The columns of a new build, but for the number its insert works out. */
export function toBuildRow(build: NewBuild, tally: SnapshotTally) {
  return {
    ...build,
    ...tallyColumns(tally),
    createdAt: new Date(build.createdAt),
    completedAt: build.completedAt === null ? null : new Date(build.completedAt),
    abandonedAt: build.abandonedAt === null ? null : new Date(build.abandonedAt),
    prunedAt: build.prunedAt === null ? null : new Date(build.prunedAt),
  };
}

/** Every `Build` column with ISO timestamps, plus the tally. */
export function toBuildRecord(row: BuildRow): BuildRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    number: row.number,
    sha: row.sha,
    branch: row.branch,
    prNumber: row.prNumber,
    mergeBaseSha: row.mergeBaseSha,
    baselineBuildId: row.baselineBuildId,
    trigger: row.trigger,
    device: row.device,
    appearance: row.appearance,
    platform: row.platform,
    target: row.target,
    runtime: row.runtime,
    ciUrl: row.ciUrl,
    cliVersion: row.cliVersion,
    pixelRatio: row.pixelRatio,
    notMeasured: row.notMeasured,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt === null ? null : row.completedAt.toISOString(),
    checkRunId: row.checkRunId !== null && row.checkRunId > 0 ? row.checkRunId : null,
    partial: row.partial,
    firstBuild: row.firstBuild,
    abandonedAt: row.abandonedAt === null ? null : row.abandonedAt.toISOString(),
    prunedAt: row.prunedAt === null ? null : row.prunedAt.toISOString(),
    storiesHash: row.storiesHash,
    modulesHash: row.modulesHash,
    unaffectedCount: row.unaffectedCount,
    checkDueAt: row.checkDueAt === null ? null : row.checkDueAt.toISOString(),
    tally: toTally(row),
  };
}

export function toSnapshotRecord(row: StoredSnapshot): SnapshotRecord {
  return {
    id: row.id,
    buildId: row.buildId,
    storyId: row.storyId,
    variant: row.variant,
    title: row.title,
    name: row.name,
    imageHash: row.imageHash,
    width: row.width,
    height: row.height,
    baselineHash: row.baselineHash,
    diffHash: row.diffHash,
    diffRatio: row.diffRatio,
    diffPixels: row.diffPixels,
    diffThreshold: row.diffThreshold,
    diffIncludeAntiAliasing: row.diffIncludeAntiAliasing,
    state: row.state,
    skipReason: row.skipReason,
    confirmRemoval: row.confirmRemoval,
    matchedApprovalHash: row.matchedApprovalHash,
    review: row.review,
    reviewedBy: row.reviewedBy,
    blank: row.blank,
    error: row.error,
    ignoredRegions: decodeIgnoredRegions(row.ignoredRegions),
    clipped: decodeClipped(row.clipped),
    reviewedAt: row.reviewedAt === null ? null : row.reviewedAt.toISOString(),
  };
}

/** A row of `snapshots` joined to its build. */
export function toHistoryRecord(row: {
  readonly build: BuildRow;
  readonly snapshot: StoredSnapshot;
}): StoryHistoryRecord {
  return { build: toBuildRecord(row.build), snapshot: toSnapshotRecord(row.snapshot) };
}

export function toSnapshotRow(
  build: { readonly id: string; readonly projectId: string },
  record: SnapshotRecord,
): StoredSnapshot {
  const reviewedAt = record.reviewedAt === null ? null : new Date(record.reviewedAt);
  const ignoredRegions = encodeIgnoredRegions(record.ignoredRegions);
  const clipped = encodeClipped(record.clipped);
  return {
    ...record,
    buildId: build.id,
    projectId: build.projectId,
    ignoredRegions,
    clipped,
    reviewedAt,
  };
}
