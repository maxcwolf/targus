import { emptyTally, type BuildScope, type ReviewState, type SnapshotTally } from '@targus/core';
import { and, asc, desc, eq, gt, inArray, isNull, lt, or, sql } from 'drizzle-orm';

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
  type NewsLine,
  type PruneRequest,
  type ReviewCommit,
  type SnapshotRecord,
  type StoryHistoryPage,
  type StoryHistoryRecord,
  type StoryRef,
  type StoryVariants,
} from '../ports/build-repository.ts';
import { newestPerCapture, newestPerDevice } from '../ports/newest-per-device.ts';
import {
  baselineForShas,
  baselineScopesOnBranch,
  buildsOfSha,
  latestBaselineOnLine,
} from './baseline-queries.ts';
import {
  buildsMatching,
  buildsOfLastCommits,
  completedBuildsOnBranch,
  newestCompletedOnBranch,
  recentBranches,
  siblingsOf,
} from './build-list-queries.ts';
import {
  checkRunClaim,
  toBuildRecord,
  toBuildRow,
  toHistoryRecord,
  toSnapshotRecord,
} from './build-rows.ts';
import { commitReview, completeWithResults } from './build-writes.ts';
import { byteOrder, returned, type PostgresDatabase } from './database.ts';
import { dueChecks, laterSnapshots, newerOnLine, recentCaptures } from './later-builds.ts';
import { pruneBuilds } from './prune-queries.ts';
import { builds, projects, snapshots } from './schema.ts';

type Reader = Pick<PostgresDatabase, 'select'>;

function snapshotsOf(db: Reader, buildId: string) {
  return db
    .select()
    .from(snapshots)
    .where(eq(snapshots.buildId, buildId))
    .orderBy(byteOrder(snapshots.storyId), byteOrder(snapshots.variant));
}

/**
 * Postgres adapter for `builds` and `snapshots`. Build reads are scoped by project (ADR 0007),
 * except `findAnyById`, whose callers authorize through the build's project.
 */
export class PostgresBuildRepository implements ApiBuildRepository {
  constructor(private readonly db: PostgresDatabase) {}

  /**
   * Two creates of one project could read the same highest number, as Postgres runs them side by
   * side, so each first locks the project's row. `FOR NO KEY UPDATE` makes creates wait for one
   * another without blocking writes that only reference the project. On a key the project already
   * used, the upsert leaves the stored build as it is and returns it (ADR 0027).
   */
  create(build: NewApiBuild, tally: SnapshotTally = emptyTally): Promise<BuildRecord> {
    const nextNumber = sql<number>`(SELECT COALESCE(MAX(${builds.number}), 0) + 1 FROM ${builds} WHERE ${builds.projectId} = ${build.projectId})`;
    return this.db.transaction(async (tx) => {
      await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, build.projectId))
        .for('no key update');
      const rows = await tx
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
        .returning();
      return toBuildRecord(returned(rows));
    });
  }

  async findById(projectId: string, buildId: string): Promise<BuildRecord | null> {
    const [row] = await this.db
      .select()
      .from(builds)
      .where(and(eq(builds.projectId, projectId), eq(builds.id, buildId)));
    return row === undefined ? null : toBuildRecord(row);
  }

  async findAnyById(buildId: string): Promise<BuildRecord | null> {
    const [row] = await this.db.select().from(builds).where(eq(builds.id, buildId));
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

  async listNewestOnLine(projectId: string, line: NewsLine): Promise<BuildRecord[]> {
    const rows = await buildsOfLastCommits(this.db, projectId, line);
    return newestPerCapture(rows.map(toBuildRecord));
  }

  async listSiblings(build: BuildRecord): Promise<BuildRecord[]> {
    return (await siblingsOf(this.db, build)).map(toBuildRecord);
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

  completeWithResults(
    buildId: string,
    records: readonly SnapshotRecord[],
    completion: BuildCompletion,
  ): Promise<boolean> {
    return completeWithResults(this.db, buildId, records, completion);
  }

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
      .set({ status: 'failed', abandonedAt: at, checkDueAt: at })
      .where(and(inArray(builds.id, dead), isWaiting))
      .returning();
    return rows.map(toBuildRecord).sort(openedFirst);
  }

  prune(request: PruneRequest, at: Date): Promise<string[]> {
    return pruneBuilds(this.db, request, at);
  }

  async findResultsDigest(buildId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ resultsDigest: builds.resultsDigest })
      .from(builds)
      .where(eq(builds.id, buildId));
    return row?.resultsDigest ?? null;
  }

  async setCheckRunId(buildId: string, checkRunId: number): Promise<void> {
    await this.db.update(builds).set({ checkRunId }).where(eq(builds.id, buildId));
  }

  async setStoriesHash(buildId: string, storiesHash: string): Promise<void> {
    await this.db.update(builds).set({ storiesHash }).where(eq(builds.id, buildId));
  }

  async setModulesHash(buildId: string, modulesHash: string): Promise<void> {
    await this.db.update(builds).set({ modulesHash }).where(eq(builds.id, buildId));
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

  async setCheckDue(buildIds: readonly string[], at: Date): Promise<void> {
    await this.db
      .update(builds)
      .set({ checkDueAt: at })
      .where(inArray(builds.id, [...buildIds]));
  }

  async clearCheckDue(buildId: string, seen: string): Promise<void> {
    await this.db
      .update(builds)
      .set({ checkDueAt: null })
      .where(and(eq(builds.id, buildId), eq(builds.checkDueAt, new Date(seen))));
  }

  async listSnapshots(buildId: string): Promise<SnapshotRecord[]> {
    return (await snapshotsOf(this.db, buildId)).map(toSnapshotRecord);
  }

  /** Reads the story's snapshots through `snapshots_story_history_idx`, then each one's build. */
  async listStoryHistory(
    projectId: string,
    story: StoryRef,
    { limit, before }: StoryHistoryPage,
  ): Promise<StoryHistoryRecord[]> {
    const rows = await this.db
      .select({ build: builds, snapshot: snapshots })
      .from(snapshots)
      .innerJoin(builds, eq(builds.id, snapshots.buildId))
      .where(
        and(
          eq(snapshots.projectId, projectId),
          eq(snapshots.storyId, story.storyId),
          eq(snapshots.variant, story.variant),
          // The index's own condition, in the same words, so that Postgres uses it.
          sql`${snapshots.state} NOT IN ('unchanged', 'skipped')`,
          eq(builds.platform, story.platform),
          before === undefined ? undefined : lt(builds.number, before),
        ),
      )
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
    const [row] = await this.db.select().from(snapshots).where(eq(snapshots.id, snapshotId));
    return row === undefined ? null : toSnapshotRecord(row);
  }

  /** Both reads see one snapshot of the database, as D1's batch gives its adapter. */
  readForReview(buildId: string): Promise<BuildReviewRead> {
    return this.db.transaction(
      async (tx) => {
        const [build] = await tx
          .select({ version: builds.reviewVersion })
          .from(builds)
          .where(eq(builds.id, buildId));
        const rows = await snapshotsOf(tx, buildId);
        return { version: build?.version ?? 0, snapshots: rows.map(toSnapshotRecord) };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  commitReview(buildId: string, readVersion: number, commit: ReviewCommit): Promise<boolean> {
    return commitReview(this.db, buildId, readVersion, commit);
  }
}
