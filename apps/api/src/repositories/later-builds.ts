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
import type { DrizzleD1Database } from 'drizzle-orm/d1';

import { builds, snapshots } from '../db/schema.ts';
import type {
  BuildRecord,
  StoryHistoryPage,
  StoryRef,
  StoryVariants,
} from '../ports/build-repository.ts';
import { isOnLine, isOnLineOfSha } from './baseline-queries.ts';
import { inStoryHistory, storyHistoryFilter } from './build-rows.ts';
import { inJson } from './json-rows.ts';

// What came after a build, how a story did lately, and whose check GitHub has yet to be told of
// (ADR 0059). The Postgres adapter has the same queries; the build contract suites hold the two to the
// same answers.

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
export function newerOnLine(db: DrizzleD1Database, build: BuildRecord) {
  const { projectId, sha, branch, prNumber, device, appearance, number, completedAt } = build;
  const before = aliasedTable(builds, 'before');
  const ofSha = (pullRequest: number | null) =>
    isOnLineOfSha(before, projectId, build, { branch, prNumber: pullRequest }, builds.sha);
  const wasBuiltBefore = db
    .select({ id: before.id })
    .from(before)
    .where(
      and(
        or(
          ofSha(prNumber),
          prNumber === null ? undefined : and(ofSha(null), isBeforePullRequest(before)),
        ),
        lt(sql`+${before.number}`, number),
      ),
    );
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

/**
 * The SQL form of `listLaterSnapshots`. The cross join makes SQLite start from the stories, through
 * `snapshots_story_history_idx`, and the ids travel as one JSON parameter: D1 binds at most 100.
 */
export function laterSnapshots(
  db: DrizzleD1Database,
  projectId: string,
  after: number,
  storyIds: readonly string[],
  review: ReviewState,
) {
  return db
    .select({ build: builds, snapshot: snapshots })
    .from(snapshots)
    .crossJoin(builds)
    .where(
      and(
        eq(snapshots.projectId, projectId),
        sql`${snapshots.storyId} IN (SELECT value FROM json_each(${JSON.stringify(storyIds)}))`,
        inStoryHistory,
        eq(snapshots.review, review),
        eq(builds.id, snapshots.buildId),
        gt(builds.number, after),
        ne(builds.status, 'in_progress'),
      ),
    )
    .orderBy(desc(builds.number));
}

/**
 * The SQL form of `listStoryHistory`: the story's snapshots through `snapshots_story_history_idx`,
 * then each one's build. The cross join is SQLite's way to fix that order: left to itself it walks
 * every build of the project to save the sort.
 */
export function storyHistory(
  db: DrizzleD1Database,
  projectId: string,
  story: StoryRef,
  { limit, before, target }: StoryHistoryPage,
) {
  return db
    .select({ build: builds, snapshot: snapshots })
    .from(snapshots)
    .crossJoin(builds)
    .where(storyHistoryFilter(projectId, story, { before, target }))
    .orderBy(desc(builds.number))
    .limit(limit);
}

/** The SQL form of `listRecentCaptures`: the project's newest builds, then the story's variants in each. */
export function recentCaptures(
  db: DrizzleD1Database,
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
export function dueChecks(
  db: DrizzleD1Database,
  dueBefore: Date,
  openedAfter: Date,
  limit: number,
) {
  return db
    .select()
    .from(builds)
    .where(and(lt(builds.checkDueAt, dueBefore), gt(builds.createdAt, openedAfter)))
    .orderBy(asc(builds.checkDueAt))
    .limit(limit);
}
