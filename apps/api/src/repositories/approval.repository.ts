import type { Approval } from '@targus/core';
import { and, asc, eq, getTableColumns, isNull, sql, type SQL } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';

import { approvals } from '../db/schema.ts';
import {
  oldestFirst,
  type ApprovalRepository,
  type ApprovedFrom,
} from '../ports/approval-repository.ts';
import { jsonChunks } from './json-rows.ts';

/** One hash pair of one story; a null `fromHash` (a `new` story) matches SQL NULL. */
function approvalPairIs(
  projectId: string,
  storyId: string,
  variant: string,
  fromHash: string | null,
  toHash: string,
): SQL | undefined {
  return and(
    eq(approvals.projectId, projectId),
    eq(approvals.storyId, storyId),
    eq(approvals.variant, variant),
    fromHash === null ? isNull(approvals.fromHash) : eq(approvals.fromHash, fromHash),
    eq(approvals.toHash, toHash),
  );
}

function toApproval(row: typeof approvals.$inferSelect): Approval {
  return {
    projectId: row.projectId,
    storyId: row.storyId,
    variant: row.variant,
    fromHash: row.fromHash,
    toHash: row.toHash,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt.toISOString(),
  };
}

/**
 * Each change looks its approvals up in `approvals_identity_unique`; the cross join keeps SQLite from
 * reading all of the project's instead. `IS` also matches a null `fromHash`.
 */
async function approvalsFrom(
  db: ReturnType<typeof drizzle>,
  projectId: string,
  changes: readonly ApprovedFrom[],
): Promise<Approval[]> {
  const keys = changes.map(({ storyId, variant, fromHash }) => [storyId, variant, fromHash]);
  const rows = await Promise.all(
    jsonChunks(keys).map((json) =>
      db
        .select(getTableColumns(approvals))
        .from(sql`json_each(${json}) AS change`)
        .crossJoin(approvals)
        .where(
          and(
            eq(approvals.projectId, projectId),
            sql`${approvals.storyId} = change.value ->> 0`,
            sql`${approvals.variant} = change.value ->> 1`,
            sql`${approvals.fromHash} IS change.value ->> 2`,
          ),
        ),
    ),
  );
  return rows.flat().sort(oldestFirst).map(toApproval);
}

/** D1 adapter for `approvals` (plan.md section 6, rule 3). */
export function createApprovalRepository(database: D1Database): ApprovalRepository {
  const db = drizzle(database);

  return {
    async listForProject(projectId) {
      const rows = await db
        .select()
        .from(approvals)
        .where(eq(approvals.projectId, projectId))
        .orderBy(asc(approvals.approvedAt), asc(approvals.id));
      return rows.map(toApproval);
    },
    listFrom: (projectId, changes) => approvalsFrom(db, projectId, changes),
    async create(id, approval) {
      // No conflict target: either unique index (approvals_identity_unique, or
      // approvals_new_story_identity_unique for a null fromHash) makes this a no-op.
      await db
        .insert(approvals)
        .values({ ...approval, id, approvedAt: new Date(approval.approvedAt) })
        .onConflictDoNothing();
    },
    async delete(...pair) {
      await db.delete(approvals).where(approvalPairIs(...pair));
    },
  };
}
