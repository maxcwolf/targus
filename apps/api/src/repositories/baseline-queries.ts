import { baselineBuildStatuses, type BuildScope } from '@targus/core';
import {
  aliasedTable,
  and,
  desc,
  eq,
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
} from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';

import { builds } from '../db/schema.ts';
import type { BuildLine } from '../ports/build-repository.ts';

// Which build is a baseline (ADR 0056), as core's `canBeBaseline` and `resolveBaseline` say it. The
// Postgres adapter has the same queries; the build contract suites hold the three to the same
// answers.

type Builds = typeof builds;

const isSignedOff = (b: Builds): SQL => inArray(b.status, [...baselineBuildStatuses]);

function canBeBaseline(b: Builds): SQL | undefined {
  return and(
    ne(b.status, 'in_progress'),
    isNull(b.abandonedAt),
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
 * The SQL form of `resolveBaseline`. `shas` travels as one JSON parameter because D1 binds at most
 * 100 parameters and the CLI sends up to 101 shas.
 */
export function baselineForShas(
  db: DrizzleD1Database,
  projectId: string,
  scope: BuildScope,
  shas: readonly string[],
) {
  const order = JSON.stringify(shas);
  return db
    .select()
    .from(builds)
    .where(
      and(
        inScope(builds, projectId, scope),
        sql`${builds.sha} IN (SELECT value FROM json_each(${order}))`,
        canBeBaseline(builds),
      ),
    )
    .orderBy(
      sql`(SELECT MIN(key) FROM json_each(${order}) WHERE value = ${builds.sha})`,
      desc(rank(builds)),
      desc(builds.createdAt),
      desc(builds.id),
    )
    .limit(1);
}

/**
 * The first build of the commit of `builds`, when `builds` is a repeat: the commit was built before,
 * and since then a baseline was built of another commit that was not.
 */
function earlierBuildOfRepeat(db: DrizzleD1Database, onLine: (b: Builds) => SQL | undefined) {
  const first = aliasedTable(builds, 'first_build_of_sha');
  const since = aliasedTable(builds, 'since');
  const before = aliasedTable(builds, 'before');
  const sinceWasBuiltBefore = db
    .select({ id: before.id })
    .from(before)
    .where(and(onLine(before), eq(before.sha, since.sha), lt(before.number, first.number)));
  return db
    .select({ id: first.id })
    .from(first)
    .innerJoin(since, gt(since.number, first.number))
    .where(
      and(
        onLine(first),
        eq(first.sha, builds.sha),
        lt(first.number, builds.number),
        onLine(since),
        ne(since.sha, builds.sha),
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
  const onLine = (b: Builds) => isOnLine(b, projectId, scope, line);
  const hasBetter = db
    .select({ id: better.id })
    .from(better)
    .where(
      and(
        onLine(better),
        eq(better.sha, builds.sha),
        canBeBaseline(better),
        gt(rank(better), rank(builds)),
      ),
    );
  return db
    .select()
    .from(builds)
    .where(
      and(
        onLine(builds),
        canBeBaseline(builds),
        notExists(hasBetter),
        notExists(earlierBuildOfRepeat(db, onLine)),
      ),
    )
    .orderBy(desc(builds.number))
    .limit(1);
}

/** The platforms and targets that have a baseline on a branch, pull requests from it left out. */
export function baselineScopesOnBranch(db: DrizzleD1Database, projectId: string, branch: string) {
  return db
    .selectDistinct({ platform: builds.platform, target: builds.target })
    .from(builds)
    .where(
      and(
        eq(builds.projectId, projectId),
        eq(builds.branch, branch),
        isNull(builds.prNumber),
        canBeBaseline(builds),
      ),
    );
}

/** Every build with results of a commit, newest first; there are as many as it was built. */
export function completedBuildsOfSha(
  db: DrizzleD1Database,
  projectId: string,
  scope: BuildScope,
  sha: string,
) {
  return db
    .select()
    .from(builds)
    .where(
      and(inScope(builds, projectId, scope), eq(builds.sha, sha), ne(builds.status, 'in_progress')),
    )
    .orderBy(desc(builds.number));
}
