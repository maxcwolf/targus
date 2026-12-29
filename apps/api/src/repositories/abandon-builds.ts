import { and, asc, inArray, lt, sql } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';

import { builds } from '../db/schema.ts';

/**
 * The SQL form of `abandon`. Reads `builds_in_progress_created_at_idx`, which holds only the builds
 * that wait.
 */
export function abandonBuilds(db: DrizzleD1Database, openedBefore: Date, at: Date, limit: number) {
  const isWaiting = sql`${builds.status} = 'in_progress'`;
  const dead = db
    .select({ id: builds.id })
    .from(builds)
    .where(and(isWaiting, lt(builds.createdAt, openedBefore)))
    .orderBy(asc(builds.createdAt))
    .limit(limit);
  return db
    .update(builds)
    .set({ status: 'failed', abandonedAt: at, checkDueAt: at })
    .where(and(inArray(builds.id, dead), isWaiting))
    .returning();
}
