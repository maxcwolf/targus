import { and, eq, getTableColumns, sql, type Query, type SQL } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import { SQLiteAsyncDialect } from 'drizzle-orm/sqlite-core';

import { approvals, builds, snapshots } from '../db/schema.ts';
import type { ApprovalChanges, ReviewCommit } from '../ports/build-repository.ts';
import { tallyColumns } from './build-rows.ts';
import { columnNames, jsonChunks, jsonRows, jsonValues, type RowColumns } from './json-rows.ts';

// The statements of `commitReview`'s one D1 batch (ADR 0013, ADR 0026).

type ApprovalRow = typeof approvals.$inferSelect;

const approvalColumns = Object.entries(
  getTableColumns(approvals),
) as unknown as RowColumns<ApprovalRow>;
const approvalNames = columnNames(approvalColumns.map(([, column]) => column));

const dialect = new SQLiteAsyncDialect();

/** `INSERT ... SELECT ... WHERE guard`, as drizzle's insert builder cannot take a condition. */
function guardedApprovalInserts(changes: ApprovalChanges, guard: SQL): Query[] {
  const rows: ApprovalRow[] = changes.record.map(({ id, approval }) => ({
    ...approval,
    id,
    approvedAt: new Date(approval.approvedAt),
  }));
  // No conflict target: either identity index makes a row a no-op, as in `ApprovalRepository.create`.
  return jsonRows(approvalColumns, rows).map((json) =>
    dialect.sqlToQuery(
      sql`INSERT INTO ${approvals} (${approvalNames}) SELECT ${jsonValues('approved', approvalColumns.length)} FROM json_each(${json}) AS approved WHERE ${guard} ON CONFLICT DO NOTHING`,
    ),
  );
}

/**
 * Removes the approval of every pair, found through `approvals_identity_unique`: the cross join
 * keeps SQLite from reading the project's approvals instead. `IS` also matches a null `fromHash`.
 */
function guardedWithdrawals(changes: ApprovalChanges, guard: SQL): Query[] {
  const pairs = changes.withdraw.map((p) => [
    p.projectId,
    p.storyId,
    p.variant,
    p.fromHash,
    p.toHash,
  ]);
  return jsonChunks(pairs).map((json) =>
    dialect.sqlToQuery(
      sql`DELETE FROM ${approvals} WHERE id IN (SELECT a.id FROM json_each(${json}) AS pair CROSS JOIN ${approvals} AS a WHERE a.project_id = pair.value ->> 0 AND a.story_id = pair.value ->> 1 AND a.variant = pair.value ->> 2 AND a.from_hash IS pair.value ->> 3 AND a.to_hash = pair.value ->> 4) AND ${guard}`,
    ),
  );
}

/**
 * The batch of one review: the snapshot decisions, then the approvals it records or withdraws,
 * each guarded by the build still being at `readVersion`, then the build's update, which bumps
 * the version under the same guard and so must come last.
 */
export function reviewCommitStatements(
  db: DrizzleD1Database,
  buildId: string,
  readVersion: number,
  commit: ReviewCommit,
): Query[] {
  const { snapshotIds, review, reviewedBy, reviewedAt, status, tally, checkDueAt } = commit;
  const atVersion = sql`EXISTS (SELECT 1 FROM ${builds} WHERE ${builds.id} = ${buildId} AND ${builds.reviewVersion} = ${readVersion})`;
  const decisions = jsonChunks(snapshotIds).map((ids) =>
    db
      .update(snapshots)
      .set({ review, reviewedBy, reviewedAt })
      .where(
        and(
          sql`${snapshots.id} IN (SELECT value FROM json_each(${ids}))`,
          eq(snapshots.buildId, buildId),
          atVersion,
        ),
      )
      .toSQL(),
  );
  const fold = db
    .update(builds)
    .set({
      status,
      checkDueAt,
      ...tallyColumns(tally),
      reviewVersion: sql`${builds.reviewVersion} + 1`,
    })
    .where(and(eq(builds.id, buildId), eq(builds.reviewVersion, readVersion)))
    .returning({ id: builds.id })
    .toSQL();
  return [
    ...decisions,
    ...guardedWithdrawals(commit.approvals, atVersion),
    ...guardedApprovalInserts(commit.approvals, atVersion),
    fold,
  ];
}
