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

import type { BuildRecord } from '../ports/build-repository.ts';
import { isOnLine } from './baseline-queries.ts';
import { inJson, type PostgresDatabase } from './database.ts';
import { builds, snapshots } from './schema.ts';

// What came after a build, and whose check GitHub has yet to be told of (ADR 0059). The D1 adapter
// has the same queries; the build contract suites hold the two to the same answers.

/** The SQL form of `findNewerOnLine`: walks the line from its newest build. */
export function newerOnLine(db: PostgresDatabase, build: BuildRecord) {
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

/** The SQL form of `listDueChecks`, through `builds_check_due_at_idx`. */
export function dueChecks(db: PostgresDatabase, dueBefore: Date, openedAfter: Date, limit: number) {
  return db
    .select()
    .from(builds)
    .where(and(lt(builds.checkDueAt, dueBefore), gt(builds.createdAt, openedAfter)))
    .orderBy(asc(builds.checkDueAt))
    .limit(limit);
}
