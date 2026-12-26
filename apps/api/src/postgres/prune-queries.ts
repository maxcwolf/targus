import { aliasedTable, sql, type SQL } from 'drizzle-orm';

import { keptDefaultBranchCommits, type PruneRequest } from '../ports/build-repository.ts';
import { canBeBaseline } from './baseline-queries.ts';
import type { PostgresDatabase } from './database.ts';
import { builds, comments, projects, snapshots } from './schema.ts';

// Which old builds lose the snapshots of their unchanged stories (ADR 0060). The D1 adapter has the
// same query; the prune contract suite holds both to the double.

const old = aliasedTable(builds, 'old');
const later = aliasedTable(builds, 'later');

/** What tells a line of builds from another, on a platform and target. */
const line = sql.raw('project_id, branch, pr_number, platform, target');

/**
 * For each line, the number from which its builds stay whole. The commits of the line that can be a
 * baseline are counted back from the one first built last: one on a pull request or a branch, which
 * is its baseline (`findLatestBaselineOnLine`), and the most a pull request is compared with on the
 * default branch. A build from before the last of them is neither the line's newest nor a baseline.
 * One pass over the builds, since the job reads those of every project.
 */
const keptLines = sql`commits AS (SELECT ${line}, MIN(number) AS first_built FROM ${builds} GROUP BY ${line}, sha HAVING MAX(CASE WHEN ${canBeBaseline(builds)} THEN 1 ELSE 0 END) = 1), counted AS (SELECT ${line}, first_built, ROW_NUMBER() OVER (PARTITION BY ${line} ORDER BY first_built DESC) AS back FROM commits), kept AS (SELECT counted.* FROM counted JOIN ${projects} ON ${projects.id} = counted.project_id WHERE back = CASE WHEN pr_number IS NULL AND branch = ${projects.defaultBranch} THEN ${sql.raw(String(keptDefaultBranchCommits))} ELSE 1 END)`;

const isBeforeKept = sql`${old.projectId} = kept.project_id AND ${old.branch} = kept.branch AND ${old.prNumber} IS NOT DISTINCT FROM kept.pr_number AND ${old.platform} = kept.platform AND ${old.target} = kept.target AND ${old.number} < kept.first_built`;

/** Of an old build nothing needs whole any more: see `ApiBuildRepository.prune`. */
const isPrunable = (createdBefore: SQL): SQL =>
  sql`${old.createdAt} < ${createdBefore} AND ${old.prunedAt} IS NULL AND ${old.abandonedAt} IS NULL AND ${old.status} IN ('passed', 'denied', 'failed') AND ${old.pendingCount} = 0 AND NOT EXISTS (SELECT 1 FROM ${builds} AS later WHERE ${later.baselineBuildId} = ${old.id} AND ${later.createdAt} >= ${createdBefore})`;

/** The builds to prune, oldest first until they have `maxSnapshots` unchanged stories together. */
function toPrune({ createdBefore, maxSnapshots }: PruneRequest): SQL {
  const size = sql`${old.unchangedCount} + ${old.skippedCount}`;
  const before = sql`${sql.param(createdBefore, builds.createdAt)}`;
  return sql`(WITH ${keptLines} SELECT id FROM (SELECT ${old.id}, ${size} AS size, SUM(${size}) OVER (ORDER BY ${old.createdAt}, ${old.id}) AS total FROM kept JOIN ${builds} AS old ON ${isBeforeKept} WHERE ${isPrunable(before)}) AS found WHERE total - size < ${maxSnapshots})`;
}

/** The snapshots a build pruned at `at` loses. A commented one stays, for its thread. */
const isCleared = (at: Date): SQL =>
  sql`${snapshots.state} IN ('unchanged', 'skipped') AND ${snapshots.buildId} IN (SELECT id FROM ${builds} WHERE pruned_at = ${sql.param(at, builds.prunedAt)}) AND NOT EXISTS (SELECT 1 FROM ${comments} WHERE ${comments.snapshotId} = ${snapshots.id})`;

/** Marks the builds, then deletes the snapshots of the ones just marked. */
export function pruneBuilds(
  db: PostgresDatabase,
  request: PruneRequest,
  at: Date,
): Promise<string[]> {
  return db.transaction(async (tx) => {
    const marked = await tx
      .update(builds)
      .set({ prunedAt: at, storiesHash: null, modulesHash: null })
      .where(sql`${builds.id} IN ${toPrune(request)}`)
      .returning({ projectId: builds.projectId });
    await tx.delete(snapshots).where(isCleared(at));
    return marked.map((build) => build.projectId);
  });
}
