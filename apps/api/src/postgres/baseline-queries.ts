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
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';

import type { BuildLine } from '../ports/build-repository.ts';
import { byteOrder, type PostgresDatabase } from './database.ts';
import { builds } from './schema.ts';

// Which build is a baseline (ADR 0056), as core's `canBeBaseline` and `resolveBaseline` say it. The
// D1 adapter has the same queries; the build contract suites hold the three to the same answers.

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

/** The SQL form of `resolveBaseline`. The commits travel as one JSON parameter, with their order. */
export function baselineForShas(
  db: PostgresDatabase,
  projectId: string,
  scope: BuildScope,
  shas: readonly string[],
) {
  return db
    .select(getTableColumns(builds))
    .from(
      sql`json_array_elements_text(${JSON.stringify(shas)}::json) WITH ORDINALITY AS wanted(value, position)`,
    )
    .innerJoin(builds, sql`${builds.sha} = wanted.value`)
    .where(and(inScope(builds, projectId, scope), canBeBaseline(builds)))
    .orderBy(
      sql`wanted.position`,
      desc(rank(builds)),
      desc(builds.createdAt),
      sql`${byteOrder(builds.id)} DESC`,
    )
    .limit(1);
}

/**
 * `NOT EXISTS`, asked for one build after the other. Postgres would rather join the builds with each
 * other, and as long as it has no statistics of the table that takes minutes for a thousand of them;
 * it does not look into a query with an `OFFSET`.
 */
const isNone = (query: SQLWrapper): SQL =>
  sql`NOT EXISTS (SELECT 1 FROM ${query} AS found OFFSET 0)`;

/**
 * The first build of the commit of `builds`, when `builds` is a repeat: the commit was built before,
 * and since then a baseline was built of another commit that was not.
 */
function earlierBuildOfRepeat(db: PostgresDatabase, onLine: (b: Builds) => SQL | undefined) {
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
        isNone(sinceWasBuiltBefore),
      ),
    );
}

/**
 * The baseline of the commit of `line` that was built last. It walks the line's builds from the
 * newest and takes the first that has no better build of its own commit, and is not a repeat of an
 * older one. Most often the newest build is neither, so it is all that is read.
 */
export function latestBaselineOnLine(
  db: PostgresDatabase,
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
        isNone(hasBetter),
        isNone(earlierBuildOfRepeat(db, onLine)),
      ),
    )
    .orderBy(desc(builds.number))
    .limit(1);
}

/** The platforms and targets that have a baseline on a branch, pull requests from it left out. */
export function baselineScopesOnBranch(db: PostgresDatabase, projectId: string, branch: string) {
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

/** Every build of a commit, newest first; there are as many as it was built. */
export function buildsOfSha(
  db: PostgresDatabase,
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
