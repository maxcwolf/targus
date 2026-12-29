import { baselineBuildStatuses, type BuildScope } from '@targus/core';
import {
  aliasedTable,
  and,
  desc,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notExists,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';

import { builds } from '../db/schema.ts';
import type { BuildLine } from '../ports/build-repository.ts';

// Which build is a baseline (ADR 0056), as core's `canBeBaseline` and `resolveBaseline` say it. The
// Postgres adapter has the same queries; the build contract suites hold the three to the same
// answers.

type Builds = typeof builds;

const isSignedOff = (b: Builds): SQL => inArray(b.status, [...baselineBuildStatuses]);

export function canBeBaseline(b: Builds): SQL | undefined {
  return and(
    ne(b.status, 'in_progress'),
    isNull(b.abandonedAt),
    isNull(b.prunedAt),
    or(
      isSignedOff(b),
      isNotNull(b.baselineBuildId),
      sql`${b.changedCount} + ${b.newCount} > ${b.pendingCount} + ${b.deniedCount}`,
    ),
  );
}

/** Higher for the better baseline of one commit: a whole build first, then a signed-off one. */
const rank = (b: Builds): SQL =>
  sql`(CASE WHEN ${b.partial} THEN 0 ELSE 2 END + CASE WHEN ${isSignedOff(b)} THEN 1 ELSE 0 END)`;

const inScope = (b: Builds, projectId: string, { platform, target }: BuildScope) =>
  and(eq(b.projectId, projectId), eq(b.platform, platform), eq(b.target, target));

/** The builds of `line` in a scope. */
export const isOnLine = (
  b: Builds,
  projectId: string,
  scope: BuildScope,
  { branch, prNumber }: BuildLine,
) =>
  and(
    inScope(b, projectId, scope),
    eq(b.branch, branch),
    prNumber === null ? isNull(b.prNumber) : eq(b.prNumber, prNumber),
  );

/**
 * As `isOnLine`, for finding a build of the line by its commit. The `+` keeps SQLite from looking for
 * it with the index of the line, which reads every build there is: a commit has only a few.
 */
export const isOnLineOfSha = (
  b: Builds,
  projectId: string,
  { platform, target }: BuildScope,
  { branch, prNumber }: BuildLine,
  sha: SQLWrapper,
) =>
  and(
    eq(b.projectId, projectId),
    eq(b.sha, sha),
    sql`+${b.platform} = ${platform}`,
    sql`+${b.target} = ${target}`,
    sql`+${b.branch} = ${branch}`,
    prNumber === null ? isNull(b.prNumber) : sql`+${b.prNumber} = ${prNumber}`,
  );

/**
 * The SQL form of `resolveBaseline`. `shas` travels as one JSON parameter because D1 binds at most
 * 100 parameters and the CLI names up to 2,000 commits. The cross join makes SQLite look up each of
 * them, where it might read every build of the platform instead.
 */
export function baselineForShas(
  db: DrizzleD1Database,
  projectId: string,
  { platform, target }: BuildScope,
  shas: readonly string[],
) {
  return db
    .select(getTableColumns(builds))
    .from(sql`json_each(${JSON.stringify(shas)}) AS wanted`)
    .crossJoin(builds)
    .where(
      and(
        eq(builds.projectId, projectId),
        sql`${builds.sha} = wanted.value`,
        sql`+${builds.platform} = ${platform}`,
        sql`+${builds.target} = ${target}`,
        canBeBaseline(builds),
      ),
    )
    .orderBy(sql`wanted.key`, desc(rank(builds)), desc(builds.createdAt), desc(builds.id))
    .limit(1);
}

/** The conditions of one line: its builds, and those of one commit on it. */
interface OnLine {
  readonly any: (b: Builds) => SQL | undefined;
  readonly ofSha: (b: Builds, sha: SQLWrapper) => SQL | undefined;
}

/**
 * The first build of the commit of `builds`, when `builds` is a repeat: the commit was built before,
 * and since then a baseline was built of another commit that was not. The cross join makes SQLite
 * look for the earlier build first, which most often is not there.
 */
function earlierBuildOfRepeat(db: DrizzleD1Database, onLine: OnLine) {
  const first = aliasedTable(builds, 'first_build_of_sha');
  const since = aliasedTable(builds, 'since');
  const before = aliasedTable(builds, 'before');
  const sinceWasBuiltBefore = db
    .select({ id: before.id })
    .from(before)
    .where(and(onLine.ofSha(before, since.sha), lt(sql`+${before.number}`, first.number)));
  return db
    .select({ id: first.id })
    .from(first)
    .crossJoin(since)
    .where(
      and(
        onLine.ofSha(first, builds.sha),
        lt(sql`+${first.number}`, builds.number),
        onLine.any(since),
        ne(since.sha, builds.sha),
        gt(since.number, first.number),
        lt(since.number, builds.number),
        canBeBaseline(since),
        notExists(sinceWasBuiltBefore),
      ),
    );
}

/**
 * The baseline of the commit of `line` that was built last. It walks the line's builds from the
 * newest and takes the first that has no better build of its own commit, and is not a repeat of an
 * older one. Most often the newest build is neither, so it is all that is read.
 */
export function latestBaselineOnLine(
  db: DrizzleD1Database,
  projectId: string,
  scope: BuildScope,
  line: BuildLine,
) {
  const better = aliasedTable(builds, 'better');
  const onLine: OnLine = {
    any: (b) => isOnLine(b, projectId, scope, line),
    ofSha: (b, sha) => isOnLineOfSha(b, projectId, scope, line, sha),
  };
  const hasBetter = db
    .select({ id: better.id })
    .from(better)
    .where(
      and(onLine.ofSha(better, builds.sha), canBeBaseline(better), gt(rank(better), rank(builds))),
    );
  return db
    .select()
    .from(builds)
    .where(
      and(
        onLine.any(builds),
        canBeBaseline(builds),
        notExists(hasBetter),
        notExists(earlierBuildOfRepeat(db, onLine)),
      ),
    )
    .orderBy(desc(builds.number))
    .limit(1);
}

/** A build of the platform and target of a row of `scopesOfBranch`. */
export const ofScope = aliasedTable(builds, 'of_scope');

/** What makes a build `ofScope`. */
export const inListedScope = (projectId: string, branch: string): SQL =>
  sql`${ofScope.projectId} = ${projectId} AND ${ofScope.branch} = ${branch} AND ${ofScope.platform} = scopes.platform AND ${ofScope.target} = scopes.target`;

/**
 * `WITH` the platforms and targets that have a build on a branch, as `scopes`. Each step jumps to the
 * next pair in the index: a `DISTINCT` would read every build of the branch.
 */
export function scopesOfBranch(projectId: string, branch: string): SQL {
  const first = (after: SQL) =>
    sql`(SELECT id FROM ${builds} WHERE project_id = ${projectId} AND branch = ${branch} ${after} ORDER BY platform, target LIMIT 1)`;
  const nextTarget = first(sql`AND platform = scopes.platform AND target > scopes.target`);
  const nextPlatform = first(sql`AND platform > scopes.platform`);
  return sql`WITH RECURSIVE scopes AS (SELECT platform, target FROM ${builds} WHERE id = ${first(sql``)} UNION ALL SELECT later.platform, later.target FROM scopes JOIN ${builds} AS later ON later.id = COALESCE(${nextTarget}, ${nextPlatform}))`;
}

/** The platforms and targets that have a baseline on a branch, pull requests from it left out. */
export function baselineScopesOnBranch(
  db: DrizzleD1Database,
  projectId: string,
  branch: string,
): Promise<BuildScope[]> {
  const isBaseline = and(
    inListedScope(projectId, branch),
    isNull(ofScope.prNumber),
    canBeBaseline(ofScope),
  );
  return db.all<BuildScope>(
    sql`${scopesOfBranch(projectId, branch)} SELECT platform, target FROM scopes WHERE EXISTS (SELECT 1 FROM ${builds} AS of_scope WHERE ${isBaseline})`,
  );
}

/** Every build of a commit, newest first; there are as many as it was built. */
export function buildsOfSha(
  db: DrizzleD1Database,
  projectId: string,
  scope: BuildScope,
  sha: string,
) {
  return db
    .select()
    .from(builds)
    .where(and(inScope(builds, projectId, scope), eq(builds.sha, sha)))
    .orderBy(desc(builds.number));
}
