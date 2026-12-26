import { emptyTally, type BuildScope, type ReviewState, type SnapshotTally } from '@targus/core';
import { and, asc, desc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { builds, snapshots } from '../db/schema.ts';
import { checkBuildPageLimit, decodeBuildCursor, toBuildPage } from '../ports/build-page.ts';
import {
  openedFirst,
  type ApiBuildRepository,
  type BranchLibraryOptions,
  type BranchScope,
  type BuildCompletion,
  type BuildLine,
  type BuildPage,
  type BuildPageRequest,
  type BuildRecord,
  type BuildReviewRead,
  type NewApiBuild,
  type PruneRequest,
  type ReviewCommit,
  type SnapshotRecord,
  type StoryHistoryPage,
  type StoryHistoryRecord,
  type StoryRef,
  type StoryVariants,
} from '../ports/build-repository.ts';
import { newestPerDevice } from '../ports/newest-per-device.ts';
import {
  baselineForShas,
  baselineScopesOnBranch,
  buildsOfSha,
  latestBaselineOnLine,
} from './baseline-queries.ts';
import {
  buildsMatching,
  completedBuildsOnBranch,
  newestCompletedOnBranch,
  recentBranches,
} from './build-list-queries.ts';
import {
  awaitsResults,
  buildAwaitsResults,
  checkRunClaim,
  firstBuildApprovals,
  guardedSnapshotInserts,
  runBatch,
  storyHistoryFilter,
  tallyColumns,
  toBuildRecord,
  toBuildRow,
  toHistoryRecord,
  toSnapshotRecord,
  toSnapshotRow,
} from './build-rows.ts';
import { dueChecks, laterSnapshots, newerOnLine, recentCaptures } from './later-builds.ts';
import { pruneBuilds } from './prune-queries.ts';
import { reviewCommitStatements } from './review-commit.ts';

/**
 * D1 adapter for `builds` and `snapshots`. Build reads are scoped by project (ADR 0007), except
 * `findAnyById`, whose callers authorize through the build's project.
 */
export class D1BuildRepository implements ApiBuildRepository {
  private readonly db;

  constructor(private readonly database: D1Database) {
    this.db = drizzle(database);
  }

  async create(build: NewApiBuild, tally: SnapshotTally = emptyTally): Promise<BuildRecord> {
    // One statement, so concurrent creates cannot both take the same number. On a key the
    // project already used, the upsert leaves the stored build as it is and returns it, so
    // concurrent replays open one build between them (ADR 0027).
    const nextNumber = sql<number>`(SELECT COALESCE(MAX(${builds.number}), 0) + 1 FROM ${builds} WHERE ${builds.projectId} = ${build.projectId})`;
    const row = await this.db
      .insert(builds)
      .values({
        ...toBuildRow(build, tally),
        idempotencyKey: build.idempotencyKey,
        number: nextNumber,
      })
      .onConflictDoUpdate({
        target: [builds.projectId, builds.idempotencyKey],
        set: { idempotencyKey: sql`${builds.idempotencyKey}` },
      })
      .returning()
      .get();
    return toBuildRecord(row);
  }

  async findById(projectId: string, buildId: string): Promise<BuildRecord | null> {
    const row = await this.db
      .select()
      .from(builds)
      .where(and(eq(builds.projectId, projectId), eq(builds.id, buildId)))
      .get();
    return row === undefined ? null : toBuildRecord(row);
  }

  async findAnyById(buildId: string): Promise<BuildRecord | null> {
    const row = await this.db.select().from(builds).where(eq(builds.id, buildId)).get();
    return row === undefined ? null : toBuildRecord(row);
  }

  /** Keyset paging on `builds_project_number_unique`: `number < cursor`, one extra row read. */
  async listForProject(projectId: string, page: BuildPageRequest): Promise<BuildPage> {
    const limit = checkBuildPageLimit(page.limit);
    const before = page.cursor === undefined ? undefined : decodeBuildCursor(page.cursor);
    const matching = buildsMatching(this.db, projectId, page, before);
    const rows = await matching.limit(limit + 1);
    return toBuildPage(rows.map(toBuildRecord), limit);
  }

  async findLatestBaselineOnLine(
    projectId: string,
    scope: BuildScope,
    line: BuildLine,
  ): Promise<BuildRecord | null> {
    const [row] = await latestBaselineOnLine(this.db, projectId, scope, line);
    return row === undefined ? null : toBuildRecord(row);
  }

  async listNewestForSha(
    projectId: string,
    scope: BuildScope,
    sha: string,
  ): Promise<BuildRecord[]> {
    const rows = await buildsOfSha(this.db, projectId, scope, sha);
    return newestPerDevice(rows.map(toBuildRecord));
  }

  async listNewestCompletedOnBranch(
    projectId: string,
    branch: string,
    options: BranchLibraryOptions,
  ): Promise<BuildRecord[]> {
    const rows = await newestCompletedOnBranch(this.db, projectId, branch, options);
    return rows.map(toBuildRecord);
  }

  async listCompletedOnBranch(
    projectId: string,
    scope: BranchScope,
    options: BranchLibraryOptions & { readonly limit: number },
  ): Promise<BuildRecord[]> {
    const completed = completedBuildsOnBranch(this.db, projectId, scope, options);
    return (await completed.limit(options.limit)).map(toBuildRecord);
  }

  async listRecentBranches(projectId: string): Promise<string[]> {
    return (await recentBranches(this.db, projectId)).map(({ branch }) => branch);
  }

  async listBaselineScopesOnBranch(projectId: string, branch: string): Promise<BuildScope[]> {
    return await baselineScopesOnBranch(this.db, projectId, branch);
  }

  async findBaselineForShas(
    projectId: string,
    scope: BuildScope,
    shas: readonly string[],
  ): Promise<BuildRecord | null> {
    if (shas.length === 0) return null;
    const [row] = await baselineForShas(this.db, projectId, scope, shas);
    return row === undefined ? null : toBuildRecord(row);
  }

  /**
   * One D1 batch, which D1 runs as a transaction. Every statement is guarded by the build still
   * having no results, and the status change comes last, so either all of it applies or none.
   * The first statement clears snapshots an `in_progress` build should not have; only builds
   * wedged by the non-atomic write this replaced have any.
   */
  async completeWithResults(
    buildId: string,
    records: readonly SnapshotRecord[],
    completion: BuildCompletion,
  ): Promise<boolean> {
    const { tally, firstBuild, ...completed } = completion;
    const rows = records.map((record) => toSnapshotRow(buildId, record));
    const clear = this.db
      .delete(snapshots)
      .where(and(eq(snapshots.buildId, buildId), buildAwaitsResults(buildId)));
    const inserts = guardedSnapshotInserts(buildId, rows);
    const complete = this.db
      .update(builds)
      .set({
        ...completed,
        firstBuild,
        abandonedAt: null,
        checkRunId: null,
        ...tallyColumns(tally),
      })
      .where(and(eq(builds.id, buildId), awaitsResults))
      .returning({ id: builds.id });
    const results = await runBatch(this.database, [
      clear.toSQL(),
      ...inserts,
      ...(firstBuild ? [firstBuildApprovals(buildId)] : []),
      complete.toSQL(),
    ]);
    return results.at(-1)?.results.length === 1;
  }

  /** Reads `builds_in_progress_created_at_idx`, which holds only the builds that wait. */
  async abandon(openedBefore: Date, at: Date, limit: number): Promise<BuildRecord[]> {
    const isWaiting = sql`${builds.status} = 'in_progress'`;
    const dead = this.db
      .select({ id: builds.id })
      .from(builds)
      .where(and(isWaiting, lt(builds.createdAt, openedBefore)))
      .orderBy(asc(builds.createdAt))
      .limit(limit);
    const rows = await this.db
      .update(builds)
      .set({ status: 'failed', abandonedAt: at })
      .where(and(inArray(builds.id, dead), isWaiting))
      .returning();
    return rows.map(toBuildRecord).sort(openedFirst);
  }

  prune(request: PruneRequest, at: Date): Promise<string[]> {
    return pruneBuilds(this.db, request, at);
  }

  async findResultsDigest(buildId: string): Promise<string | null> {
    const row = await this.db
      .select({ resultsDigest: builds.resultsDigest })
      .from(builds)
      .where(eq(builds.id, buildId))
      .get();
    return row?.resultsDigest ?? null;
  }

  async setCheckRunId(buildId: string, checkRunId: number): Promise<void> {
    await this.db.update(builds).set({ checkRunId }).where(eq(builds.id, buildId));
  }

  async setStoriesHash(buildId: string, storiesHash: string): Promise<void> {
    await this.db.update(builds).set({ storiesHash }).where(eq(builds.id, buildId));
  }

  /** The claim lives in `check_run_id` as minus its time in ms; see `checkRunClaim`. */
  async claimCheckRun(buildId: string, claimedAt: Date, staleBefore: Date): Promise<boolean> {
    const free = or(
      isNull(builds.checkRunId),
      and(lt(builds.checkRunId, 0), gt(builds.checkRunId, checkRunClaim(staleBefore))),
    );
    const claimed = await this.db
      .update(builds)
      .set({ checkRunId: checkRunClaim(claimedAt) })
      .where(and(eq(builds.id, buildId), free))
      .returning({ id: builds.id });
    return claimed.length === 1;
  }

  async releaseCheckRunClaim(buildId: string, claimedAt: Date): Promise<void> {
    await this.db
      .update(builds)
      .set({ checkRunId: null })
      .where(and(eq(builds.id, buildId), eq(builds.checkRunId, checkRunClaim(claimedAt))));
  }

  async findNewerOnLine(build: BuildRecord): Promise<BuildRecord | null> {
    const [row] = await newerOnLine(this.db, build);
    return row === undefined ? null : toBuildRecord(row);
  }

  async listLaterSnapshots(
    projectId: string,
    after: number,
    storyIds: readonly string[],
    review: ReviewState,
    limit: number,
  ): Promise<StoryHistoryRecord[]> {
    const rows = await laterSnapshots(this.db, projectId, after, storyIds, review).limit(limit);
    return rows.map(toHistoryRecord);
  }

  async listDueChecks(dueBefore: Date, openedAfter: Date, limit: number): Promise<BuildRecord[]> {
    return (await dueChecks(this.db, dueBefore, openedAfter, limit)).map(toBuildRecord);
  }

  async setCheckDue(buildId: string, at: Date): Promise<void> {
    await this.db.update(builds).set({ checkDueAt: at }).where(eq(builds.id, buildId));
  }

  async clearCheckDue(buildId: string, seen: string): Promise<void> {
    await this.db
      .update(builds)
      .set({ checkDueAt: null })
      .where(and(eq(builds.id, buildId), eq(builds.checkDueAt, new Date(seen))));
  }

  async listSnapshots(buildId: string): Promise<SnapshotRecord[]> {
    const rows = await this.db
      .select()
      .from(snapshots)
      .where(eq(snapshots.buildId, buildId))
      .orderBy(asc(snapshots.storyId), asc(snapshots.variant));
    return rows.map(toSnapshotRecord);
  }

  /**
   * Reads the story's snapshots through `snapshots_story_history_idx`, then each one's build. The
   * cross join is SQLite's way to fix that order: left to itself it walks every build of the
   * project to save the sort.
   */
  async listStoryHistory(
    projectId: string,
    story: StoryRef,
    { limit, before }: StoryHistoryPage,
  ): Promise<StoryHistoryRecord[]> {
    const rows = await this.db
      .select({ build: builds, snapshot: snapshots })
      .from(snapshots)
      .crossJoin(builds)
      .where(storyHistoryFilter(projectId, story, before))
      .orderBy(desc(builds.number))
      .limit(limit);
    return rows.map(toHistoryRecord);
  }

  async listRecentCaptures(
    projectId: string,
    story: StoryVariants,
    builds: number,
  ): Promise<StoryHistoryRecord[]> {
    return (await recentCaptures(this.db, projectId, story, builds)).map(toHistoryRecord);
  }

  async findSnapshotById(snapshotId: string): Promise<SnapshotRecord | null> {
    const row = await this.db.select().from(snapshots).where(eq(snapshots.id, snapshotId)).get();
    return row === undefined ? null : toSnapshotRecord(row);
  }

  async readForReview(buildId: string): Promise<BuildReviewRead> {
    const [versions, rows] = await this.db.batch([
      this.db.select({ version: builds.reviewVersion }).from(builds).where(eq(builds.id, buildId)),
      this.db
        .select()
        .from(snapshots)
        .where(eq(snapshots.buildId, buildId))
        .orderBy(asc(snapshots.storyId), asc(snapshots.variant)),
    ]);
    return { version: versions[0]?.version ?? 0, snapshots: rows.map(toSnapshotRecord) };
  }

  /**
   * One D1 batch (one transaction), every statement guarded by the build still being at
   * `readVersion` and the build's own update last (see review-commit.ts). So the tally written
   * is always the one of the snapshots as stored at commit time, and the approvals change only
   * with the decision that changes them.
   */
  async commitReview(buildId: string, readVersion: number, commit: ReviewCommit): Promise<boolean> {
    const statements = reviewCommitStatements(this.db, buildId, readVersion, commit);
    const results = await runBatch(this.database, statements);
    return results.at(-1)?.results.length === 1;
  }
}
