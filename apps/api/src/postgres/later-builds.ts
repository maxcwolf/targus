import type { ReviewState } from '@targus/core';
import {
  aliasedTable,
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  isNull,
  lt,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';

import type {
  BuildRecord,
  StoryHistoryPage,
  StoryRef,
  StoryVariants,
} from '../ports/build-repository.ts';
import { isOnLine } from './baseline-queries.ts';
import { inJson, type PostgresDatabase } from './database.ts';
import { builds, snapshots } from './schema.ts';

// What came after a build, how a story did lately, and whose check GitHub has yet to be told of
// (ADR 0059). The D1 adapter has the same queries; the build contract suites hold the two to the same
// answers.

type Builds = typeof builds;

/** The builds of the branch of `build`, on its platform and target. */
const isOfBranch = (b: Builds, { projectId, branch, platform, target }: BuildRecord) =>
  and(
    eq(b.projectId, projectId),
    eq(b.branch, branch),
    eq(b.platform, platform),
    eq(b.target, target),
  );

/** Whether `b` had no pull request yet, though it is not of the default branch. */
const isBeforePullRequest = (b: Builds) => and(isNull(b.prNumber), eq(b.trigger, 'pr'));

/** The SQL form of `earlierOnLine` (ports/newer-on-line.ts). */
export const isEarlierOnLine = (b: Builds, build: BuildRecord) =>
  and(
    isOfBranch(b, build),
    build.prNumber === null
      ? isNull(b.prNumber)
      : or(eq(b.prNumber, build.prNumber), isBeforePullRequest(b)),
    lt(b.number, build.number),
  );

/** The later builds that go on from `build`. */
const isLaterOnLine = (b: Builds, build: BuildRecord) =>
  and(
    build.prNumber === null && build.trigger === 'pr'
      ? isOfBranch(b, build)
      : isOnLine(b, build.projectId, build, build),
    gt(b.number, build.number),
  );

/** The SQL form of `findNewerOnLine`: walks the line from its newest build. */
export function newerOnLine(db: PostgresDatabase, build: BuildRecord) {
  const { sha, device, appearance, completedAt } = build;
  const before = aliasedTable(builds, 'before');
  const wasBuiltBefore = db
    .select({ id: before.id })
    .from(before)
    .where(and(isEarlierOnLine(before, build), eq(before.sha, builds.sha)));
  // As `replaces` says it: of a partial build only when it got its results later.
  const replaces = and(
    eq(builds.sha, sha),
    eq(builds.device, device),
    appearance === null ? isNull(builds.appearance) : eq(builds.appearance, appearance),
    or(
      eq(builds.partial, false),
      completedAt === null ? undefined : gte(builds.completedAt, new Date(completedAt)),
    ),
  );
  return db
    .select()
    .from(builds)
    .where(
      and(
        isLaterOnLine(builds, build),
        ne(builds.status, 'in_progress'),
        isNull(builds.abandonedAt),
        or(replaces, and(ne(builds.sha, sha), notExists(wasBuiltBefore))),
      ),
    )
    .orderBy(desc(builds.number))
    .limit(1);
}

/** The SQL form of `listLaterSnapshots`, through `snapshots_story_history_idx`. */
export function laterSnapshots(
  db: PostgresDatabase,
  projectId: string,
  after: number,
  storyIds: readonly string[],
  review: ReviewState,
) {
  return db
    .select({ build: builds, snapshot: snapshots })
    .from(snapshots)
    .innerJoin(builds, eq(builds.id, snapshots.buildId))
    .where(
      and(
        eq(snapshots.projectId, projectId),
        inJson(snapshots.storyId, storyIds),
        // The index's own condition, in the same words, so that Postgres uses it.
        sql`${snapshots.state} NOT IN ('unchanged', 'skipped')`,
        eq(snapshots.review, review),
        gt(builds.number, after),
        ne(builds.status, 'in_progress'),
      ),
    )
    .orderBy(desc(builds.number));
}

/**
 * The SQL form of `listStoryHistory`: the story's snapshots through `snapshots_story_history_idx`,
 * then each one's build.
 */
export function storyHistory(
  db: PostgresDatabase,
  projectId: string,
  story: StoryRef,
  { limit, before, target }: StoryHistoryPage,
) {
  return db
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
        target === undefined ? undefined : eq(builds.target, target),
        before === undefined ? undefined : lt(builds.number, before),
      ),
    )
    .orderBy(desc(builds.number))
    .limit(limit);
}

/** The SQL form of `listRecentCaptures`: the project's newest builds, then the story's variants in each. */
export function recentCaptures(
  db: PostgresDatabase,
  projectId: string,
  { platform, storyId, variants }: StoryVariants,
  count: number,
) {
  const recent = db
    .select({ id: builds.id })
    .from(builds)
    .where(and(eq(builds.projectId, projectId), eq(builds.platform, platform)))
    .orderBy(desc(builds.number))
    .limit(count)
    .as('recent');
  return db
    .select({ build: builds, snapshot: snapshots })
    .from(recent)
    .innerJoin(builds, eq(builds.id, recent.id))
    .innerJoin(
      snapshots,
      and(
        eq(snapshots.buildId, recent.id),
        eq(snapshots.storyId, storyId),
        inJson(snapshots.variant, variants),
      ),
    )
    .orderBy(desc(builds.number));
}

/** The SQL form of `listDueChecks`, through `builds_check_due_at_idx`. */
export function dueChecks(db: PostgresDatabase, dueBefore: Date, openedAfter: Date, limit: number) {
  return db
    .select()
    .from(builds)
    .where(and(lt(builds.checkDueAt, dueBefore), gt(builds.createdAt, openedAfter)))
    .orderBy(asc(builds.checkDueAt))
    .limit(limit);
}
