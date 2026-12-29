import { maxBuildSiblings } from '@targus/core';
import {
  aliasedTable,
  and,
  desc,
  eq,
  getTableColumns,
  inArray,
  isNull,
  lt,
  max,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';

import { builds } from '../db/schema.ts';
import type {
  BranchLibraryOptions,
  BranchScope,
  BuildFilter,
  BuildRecord,
  NewsLine,
} from '../ports/build-repository.ts';
import { branchesFromBuilds, maxBranches } from '../ports/recent-branches.ts';
import { inListedScope, ofScope, scopesOfBranch } from './baseline-queries.ts';

// The lists the review UI browses builds by. The Postgres adapter has the same queries; the build
// contract suites hold both to the same answers.

/** The project's builds that match `filter`, newest first, from below the number `before`. */
export function buildsMatching(
  db: DrizzleD1Database,
  projectId: string,
  { branch, platform, status, prNumber }: BuildFilter,
  before: number | undefined,
) {
  return db
    .select()
    .from(builds)
    .where(
      and(
        eq(builds.projectId, projectId),
        before === undefined ? undefined : lt(builds.number, before),
        branch === undefined ? undefined : eq(builds.branch, branch),
        platform === undefined ? undefined : eq(builds.platform, platform),
        status === undefined ? undefined : eq(builds.status, status),
        prNumber === undefined ? undefined : eq(builds.prNumber, prNumber),
      ),
    )
    .orderBy(desc(builds.number));
}

/** Of the builds of a line, those that finished and left no story out. */
const isWhole = (b: typeof builds) => and(ne(b.status, 'in_progress'), eq(b.partial, false));

/** Of the builds of a branch, those that have results, whatever their outcome. */
const isCompleted = (b: typeof builds, { pullRequests }: BranchLibraryOptions) =>
  and(
    pullRequests ? undefined : isNull(b.prNumber),
    ne(b.status, 'in_progress'),
    isNull(b.abandonedAt),
  );

/** The newest build with results of each platform and target of a branch, newest first. */
export function newestCompletedOnBranch(
  db: DrizzleD1Database,
  projectId: string,
  branch: string,
  options: BranchLibraryOptions,
) {
  const isOfScope = and(inListedScope(projectId, branch), isCompleted(ofScope, options));
  const newest = sql`SELECT id FROM ${builds} AS of_scope WHERE ${isOfScope} ORDER BY number DESC LIMIT 1`;
  return db
    .select()
    .from(builds)
    .where(
      sql`${builds.id} IN (${scopesOfBranch(projectId, branch)} SELECT (${newest}) FROM scopes)`,
    )
    .orderBy(desc(builds.number));
}

/** The numbers of the last build with a whole result of each platform and target of a branch. */
function newestOfBranch(projectId: string, branch: string): SQL {
  const isOfScope = and(
    inListedScope(projectId, branch),
    isNull(ofScope.prNumber),
    isWhole(ofScope),
  );
  const newest = sql`SELECT number FROM ${builds} AS of_scope WHERE ${isOfScope} ORDER BY number DESC LIMIT 1`;
  return sql`(${scopesOfBranch(projectId, branch)} SELECT (${newest}) FROM scopes)`;
}

/** As `newestOfBranch`, for a pull request, which has few builds. */
function newestOfPull(db: DrizzleD1Database, projectId: string, prNumber: number) {
  return db
    .select({ number: max(builds.number) })
    .from(builds)
    .where(and(eq(builds.projectId, projectId), eq(builds.prNumber, prNumber), isWhole(builds)))
    .groupBy(builds.platform, builds.target);
}

/**
 * The builds of the commit each platform and target of the line was built from last. The cross
 * join and the `+` have SQLite find them by their commit, not by the line, which reads every build
 * there is.
 */
export function buildsOfLastCommits(db: DrizzleD1Database, projectId: string, line: NewsLine) {
  const last = aliasedTable(builds, 'last');
  const isOnLine =
    'prNumber' in line
      ? sql`+${builds.prNumber} = ${line.prNumber}`
      : sql`+${builds.branch} = ${line.branch} AND +${builds.prNumber} IS NULL`;
  const sameCommit = and(
    eq(builds.projectId, projectId),
    eq(builds.sha, last.sha),
    sql`+${builds.platform} = ${last.platform}`,
    sql`+${builds.target} = ${last.target}`,
  );
  const newest =
    'prNumber' in line
      ? sql`${newestOfPull(db, projectId, line.prNumber)}`
      : newestOfBranch(projectId, line.branch);
  return db
    .select(getTableColumns(builds))
    .from(last)
    .crossJoin(builds)
    .where(
      and(
        eq(last.projectId, projectId),
        sql`${last.number} IN ${newest}`,
        sameCommit,
        isOnLine,
        isWhole(builds),
      ),
    )
    .orderBy(desc(builds.number));
}

/** The builds with results of one platform and target of a branch, newest first. */
export function completedBuildsOnBranch(
  db: DrizzleD1Database,
  projectId: string,
  { branch, platform, target }: BranchScope,
  options: BranchLibraryOptions,
) {
  const inScope = and(
    eq(builds.projectId, projectId),
    eq(builds.branch, branch),
    eq(builds.platform, platform),
    eq(builds.target, target),
  );
  return db
    .select()
    .from(builds)
    .where(and(inScope, isCompleted(builds, options)))
    .orderBy(desc(builds.number));
}

/** The newest build each other platform and target has of the commit of `build`. */
export function siblingsOf(
  db: DrizzleD1Database,
  { projectId, sha, platform, target }: BuildRecord,
) {
  const ofCommit = and(eq(builds.projectId, projectId), eq(builds.sha, sha));
  const newest = db
    .select({ number: max(builds.number) })
    .from(builds)
    .where(ofCommit)
    .groupBy(builds.platform, builds.target);
  const isOther = or(ne(builds.platform, platform), ne(builds.target, target));
  return db
    .select()
    .from(builds)
    .where(and(ofCommit, inArray(builds.number, newest), isOther))
    .orderBy(builds.platform, builds.target)
    .limit(maxBuildSiblings);
}

/** The branches of the project's newest builds, the one built last first. */
export function recentBranches(db: DrizzleD1Database, projectId: string) {
  const recent = db
    .select({ branch: builds.branch, number: builds.number })
    .from(builds)
    .where(eq(builds.projectId, projectId))
    .orderBy(desc(builds.number))
    .limit(branchesFromBuilds)
    .as('recent');
  return db
    .select({ branch: recent.branch })
    .from(recent)
    .groupBy(recent.branch)
    .orderBy(desc(max(recent.number)))
    .limit(maxBranches);
}
