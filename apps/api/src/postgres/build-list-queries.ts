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
} from 'drizzle-orm';

import type {
  BranchLibraryOptions,
  BranchScope,
  BuildFilter,
  BuildRecord,
  NewsLine,
} from '../ports/build-repository.ts';
import { branchesFromBuilds, maxBranches } from '../ports/recent-branches.ts';
import type { PostgresDatabase } from './database.ts';
import { builds } from './schema.ts';

// The lists the review UI browses builds by. The D1 adapter has the same queries; the build
// contract suites hold both to the same answers.

/** The project's builds that match `filter`, newest first, from below the number `before`. */
export function buildsMatching(
  db: PostgresDatabase,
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

/** The builds of a branch that have results, whatever their outcome. */
const completedOnBranch = (
  projectId: string,
  branch: string,
  { pullRequests }: BranchLibraryOptions,
) =>
  and(
    eq(builds.projectId, projectId),
    eq(builds.branch, branch),
    pullRequests ? undefined : isNull(builds.prNumber),
    ne(builds.status, 'in_progress'),
    isNull(builds.abandonedAt),
  );

/** The newest build with results of each platform and target of a branch, newest first. */
export function newestCompletedOnBranch(
  db: PostgresDatabase,
  projectId: string,
  branch: string,
  options: BranchLibraryOptions,
) {
  const newest = db
    .select({ number: max(builds.number) })
    .from(builds)
    .where(completedOnBranch(projectId, branch, options))
    .groupBy(builds.platform, builds.target);
  return db
    .select()
    .from(builds)
    .where(and(eq(builds.projectId, projectId), inArray(builds.number, newest)))
    .orderBy(desc(builds.number));
}

/** The finished, whole builds of a pull request or a branch. */
const finishedOnLine = (b: typeof builds, projectId: string, line: NewsLine) =>
  and(
    eq(b.projectId, projectId),
    'prNumber' in line
      ? eq(b.prNumber, line.prNumber)
      : and(eq(b.branch, line.branch), isNull(b.prNumber)),
    ne(b.status, 'in_progress'),
    eq(b.partial, false),
  );

/** The builds of the commit each platform and target of the line was built from last. */
export function buildsOfLastCommits(db: PostgresDatabase, projectId: string, line: NewsLine) {
  const last = aliasedTable(builds, 'last');
  const newest = db
    .select({ number: max(builds.number) })
    .from(builds)
    .where(finishedOnLine(builds, projectId, line))
    .groupBy(builds.platform, builds.target);
  const sameCommit = and(
    eq(builds.platform, last.platform),
    eq(builds.target, last.target),
    eq(builds.sha, last.sha),
  );
  return db
    .select(getTableColumns(builds))
    .from(last)
    .innerJoin(builds, and(finishedOnLine(builds, projectId, line), sameCommit))
    .where(and(eq(last.projectId, projectId), inArray(last.number, newest)))
    .orderBy(desc(builds.number));
}

/** The builds with results of one platform and target of a branch, newest first. */
export function completedBuildsOnBranch(
  db: PostgresDatabase,
  projectId: string,
  { branch, platform, target }: BranchScope,
  options: BranchLibraryOptions,
) {
  const inScope = and(eq(builds.platform, platform), eq(builds.target, target));
  return db
    .select()
    .from(builds)
    .where(and(completedOnBranch(projectId, branch, options), inScope))
    .orderBy(desc(builds.number));
}

/** The newest build each other platform and target has of the commit of `build`. */
export function siblingsOf(
  db: PostgresDatabase,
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
export function recentBranches(db: PostgresDatabase, projectId: string) {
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
