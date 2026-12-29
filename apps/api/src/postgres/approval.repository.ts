import type { Approval } from '@targus/core';
import { and, asc, eq, getTableColumns, isNull, sql, type SQL } from 'drizzle-orm';

import { oldestFirst, type ApprovalRepository } from '../ports/approval-repository.ts';
import { byteOrder, type PostgresDatabase } from './database.ts';
import { approvals } from './schema.ts';

/** One hash pair of one story; a null `fromHash` (a `new` story) matches SQL NULL. */
export function approvalPairIs(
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

/** Postgres adapter for `approvals` (plan.md section 6, rule 3). */
export function createPostgresApprovalRepository(db: PostgresDatabase): ApprovalRepository {
  return {
    async listForProject(projectId) {
      const rows = await db
        .select()
        .from(approvals)
        .where(eq(approvals.projectId, projectId))
        .orderBy(asc(approvals.approvedAt), byteOrder(approvals.id));
      return rows.map(toApproval);
    },
    async listFrom(projectId, changes) {
      if (changes.length === 0) return [];
      const keys = changes.map(({ storyId, variant, fromHash }) => [storyId, variant, fromHash]);
      const rows = await db
        .select(getTableColumns(approvals))
        .from(sql`json_array_elements(${JSON.stringify(keys)}::json) AS change`)
        .innerJoin(
          approvals,
          and(
            eq(approvals.projectId, projectId),
            sql`${approvals.storyId} = change ->> 0`,
            sql`${approvals.variant} = change ->> 1`,
            sql`${approvals.fromHash} IS NOT DISTINCT FROM change ->> 2`,
          ),
        );
      return rows.sort(oldestFirst).map(toApproval);
    },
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
