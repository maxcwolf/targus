import type { NewBuild, SnapshotTally } from '@targus/core';
import {
  and,
  eq,
  getTableColumns,
  isNotNull,
  lt,
  or,
  sql,
  type Query,
  type SQL,
} from 'drizzle-orm';
import { SQLiteAsyncDialect } from 'drizzle-orm/sqlite-core';

import { approvals, builds, snapshots } from '../db/schema.ts';
import type {
  BuildRecord,
  SnapshotRecord,
  StoryHistoryRecord,
  StoryHistoryPage,
  StoryRef,
} from '../ports/build-repository.ts';
import {
  decodeClipped,
  decodeIgnoredRegions,
  encodeClipped,
  encodeIgnoredRegions,
} from '../ports/snapshot-json.ts';
import { columnNames, jsonRows, jsonValues, type RowColumns } from './json-rows.ts';

// Row mappings of `builds` and `snapshots`, and the guarded statements their writes share.

type StoredSnapshot = typeof snapshots.$inferSelect;
/** A snapshot to insert; the insert itself reads `project_id` from the build. */
type SnapshotRow = Omit<StoredSnapshot, 'projectId'>;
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

export function toSnapshotRow(buildId: string, record: SnapshotRecord): SnapshotRow {
  const reviewedAt = record.reviewedAt === null ? null : new Date(record.reviewedAt);
  const ignoredRegions = encodeIgnoredRegions(record.ignoredRegions);
  const clipped = encodeClipped(record.clipped);
  return { ...record, buildId, ignoredRegions, clipped, reviewedAt };
}

/** Of a build that has no results: it waits for them, or was given up on, and still takes them. */
export const awaitsResults = or(eq(builds.status, 'in_progress'), isNotNull(builds.abandonedAt));

/** True while `buildId` has no results. */
export function buildAwaitsResults(buildId: string): SQL {
  return sql`EXISTS (SELECT 1 FROM ${builds} WHERE ${builds.id} = ${buildId} AND ${awaitsResults})`;
}

const { projectId: projectIdColumn, ...rowColumns } = getTableColumns(snapshots);
const columns = Object.entries(rowColumns) as unknown as RowColumns<SnapshotRow>;
const insertedNames = columnNames([...columns.map(([, column]) => column), projectIdColumn]);

const dialect = new SQLiteAsyncDialect();

/**
 * Run compiled statements as one D1 batch, which D1 executes as a single transaction. Drizzle's
 * own `batch` cannot bind the parameters of a raw `sql` statement, hence D1's directly.
 */
export function runBatch(database: D1Database, queries: readonly Query[]): Promise<D1Result[]> {
  return database.batch(queries.map((query) => database.prepare(query.sql).bind(...query.params)));
}

/**
 * `INSERT` statements for `rows`, each a no-op unless the build still has no results when it
 * runs. Drizzle's insert builder cannot take a condition, so this is an `INSERT ... SELECT` of that
 * one build joined to the rows, which also gives them its project.
 */
export function guardedSnapshotInserts(buildId: string, rows: readonly SnapshotRow[]): Query[] {
  return jsonRows(columns, rows).map((json) =>
    dialect.sqlToQuery(
      sql`INSERT INTO ${snapshots} (${insertedNames}) SELECT ${jsonValues('stories', columns.length)}, ${builds.projectId} FROM ${builds} CROSS JOIN json_each(${json}) AS stories WHERE ${builds.id} = ${buildId} AND ${awaitsResults}`,
    ),
  );
}

/**
 * Records the new stories of a first build as approvals, from its stored snapshots, under their ids
 * (`BuildCompletion.firstBuild`). A no-op like the inserts above. Binds three parameters.
 */
export function firstBuildApprovals(buildId: string): Query {
  return dialect.sqlToQuery(
    sql`INSERT INTO ${approvals} (id, project_id, story_id, variant, to_hash, approved_by, approved_at) SELECT id, project_id, story_id, variant, image_hash, reviewed_by, reviewed_at FROM ${snapshots} WHERE build_id = ${buildId} AND state = 'new' AND reviewed_by IS NOT NULL AND ${buildAwaitsResults(buildId)} ON CONFLICT DO NOTHING`,
  );
}

/** The condition of `snapshots_story_history_idx`; SQLite uses the index only for these words. */
export const inStoryHistory = sql`${snapshots.state} NOT IN ('unchanged', 'skipped')`;

/**
 * The rows of a story's history in `snapshots` joined to `builds`: the project's builds of the
 * story's platform, and target, in which something happened to it.
 */
export function storyHistoryFilter(
  projectId: string,
  story: StoryRef,
  { before, target }: Omit<StoryHistoryPage, 'limit'> = {},
): SQL | undefined {
  return and(
    eq(snapshots.projectId, projectId),
    eq(snapshots.storyId, story.storyId),
    eq(snapshots.variant, story.variant),
    inStoryHistory,
    eq(builds.id, snapshots.buildId),
    eq(builds.platform, story.platform),
    target === undefined ? undefined : eq(builds.target, target),
    before === undefined ? undefined : lt(builds.number, before),
  );
}
