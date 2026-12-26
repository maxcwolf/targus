import type { ReviewState } from '@targus/core';
import {
  aliasedTable,
  and,
  asc,
  desc,
  eq,
  gt,
  isNull,
  lt,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';

import { builds, snapshots } from '../db/schema.ts';
import type { BuildRecord, StoryVariants } from '../ports/build-repository.ts';
import { isOnLine } from './baseline-queries.ts';
import { inStoryHistory } from './build-rows.ts';
import { inJson } from './json-rows.ts';

// What came after a build, how a story did lately, and whose check GitHub has yet to be told of
// (ADR 0059). The Postgres adapter has the same queries; the build contract suites hold the two to the
// same answers.

/** The SQL form of `findNewerOnLine`: walks the line from its newest build. */
export function newerOnLine(db: DrizzleD1Database, build: BuildRecord) {
  const { projectId, sha, device, appearance, number } = build;
  const before = aliasedTable(builds, 'before');
  const wasBuiltBefore = db
    .select({ id: before.id })
    .from(before)
    .where(
      and(
        isOnLine(before, projectId, build, build),
        eq(before.sha, builds.sha),
        lt(before.number, number),
      ),
    );
  const isSameCapture = and(
    eq(builds.sha, sha),
    eq(builds.device, device),
    appearance === null ? isNull(builds.appearance) : eq(builds.appearance, appearance),
  );
  return db
    .select()
    .from(builds)
    .where(
      and(
        isOnLine(builds, projectId, build, build),
        gt(builds.number, number),
        ne(builds.status, 'in_progress'),
        isNull(builds.abandonedAt),
        or(isSameCapture, and(ne(builds.sha, sha), notExists(wasBuiltBefore))),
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
