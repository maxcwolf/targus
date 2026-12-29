import { canBeBaseline, maxBuildSiblings, resolveBaseline, type BuildScope } from '@targus/core';

import type {
  ApiBuildRepository,
  BranchLibraryOptions,
  BuildFilter,
  BuildLine,
  BuildRecord,
  NewsLine,
} from '../../src/ports/build-repository.ts';
import { checkBuildPageLimit, decodeBuildCursor, toBuildPage } from '../../src/ports/build-page.ts';
import { newerOnLine } from '../../src/ports/newer-on-line.ts';
import { newestPerCapture, newestPerDevice } from '../../src/ports/newest-per-device.ts';
import { branchesFromBuilds, maxBranches } from '../../src/ports/recent-branches.ts';

const inScope = (build: BuildRecord, scope: BuildScope): boolean =>
  build.platform === scope.platform && build.target === scope.target;

const firstOfEachScope = (builds: readonly BuildRecord[]): BuildRecord[] =>
  builds.filter((b, index) => builds.findIndex((other) => inScope(other, b)) === index);

const matches = (build: BuildRecord, filter: BuildFilter): boolean =>
  [
    [filter.branch, build.branch],
    [filter.platform, build.platform],
    [filter.status, build.status],
    [filter.prNumber, build.prNumber],
  ].every(([wanted, value]) => wanted === undefined || wanted === value);

/** As `findLatestBaselineOnLine` says: the commits of the line, from the one built last. */
function latestBaselineOnLine(
  builds: readonly BuildRecord[],
  scope: BuildScope,
  line: BuildLine,
): BuildRecord | null {
  const onLine = builds
    .filter((b) => inScope(b, scope) && b.branch === line.branch && b.prNumber === line.prNumber)
    .sort((a, b) => a.number - b.number);
  const lastBuiltFirst = [...new Set(onLine.map((b) => b.sha))].reverse();
  return resolveBaseline(scope, lastBuiltFirst, onLine);
}

/** As `listNewestOnLine` says, of the project's `builds`, newest first. */
function newestOnLine(builds: readonly BuildRecord[], line: NewsLine): BuildRecord[] {
  const isOnLine = (b: BuildRecord) =>
    'prNumber' in line
      ? b.prNumber === line.prNumber
      : b.branch === line.branch && b.prNumber === null;
  const done = builds.filter((b) => isOnLine(b) && b.status !== 'in_progress' && !b.partial);
  const last = firstOfEachScope(done);
  return newestPerCapture(
    done.filter((b) => last.some((other) => inScope(other, b) && other.sha === b.sha)),
  );
}

/** As `listSiblings` says, of the project's `builds`, newest first. */
const siblingsOf = (builds: readonly BuildRecord[], build: BuildRecord): BuildRecord[] =>
  firstOfEachScope(builds.filter(({ sha }) => sha === build.sha))
    .filter((other) => !inScope(other, build))
    .sort((a, b) => a.platform.localeCompare(b.platform) || a.target.localeCompare(b.target))
    .slice(0, maxBuildSiblings);

type NewestFirst = (projectId: string) => BuildRecord[];

/** What the review UI finds builds with. */
function listQueries(
  newestFirst: NewestFirst,
): Pick<
  ApiBuildRepository,
  | 'listForProject'
  | 'listNewestCompletedOnBranch'
  | 'listNewestOnLine'
  | 'listSiblings'
  | 'listCompletedOnBranch'
  | 'listRecentBranches'
  | 'findNewerOnLine'
> {
  const completedOnBranch = (
    projectId: string,
    branch: string,
    { pullRequests }: BranchLibraryOptions,
  ): BuildRecord[] =>
    newestFirst(projectId).filter(
      (b) =>
        b.branch === branch &&
        (pullRequests || b.prNumber === null) &&
        b.status !== 'in_progress' &&
        b.abandonedAt === null,
    );
  return {
    findNewerOnLine: (build) =>
      Promise.resolve(newerOnLine(newestFirst(build.projectId), build) ?? null),
    // As the D1 query: validate first, then `number < cursor`, newest first, one extra build.
    // A rejected promise, not a throw, for a bad limit or cursor, as the D1 adapter's.
    listForProject: (projectId, { limit, cursor, ...filter }) =>
      Promise.resolve().then(() => {
        const checked = checkBuildPageLimit(limit);
        const before = cursor === undefined ? Infinity : decodeBuildCursor(cursor);
        const older = newestFirst(projectId).filter((b) => b.number < before && matches(b, filter));
        return toBuildPage(older.slice(0, checked + 1), checked);
      }),
    listNewestCompletedOnBranch: (projectId, branch, options) =>
      Promise.resolve(firstOfEachScope(completedOnBranch(projectId, branch, options))),
    listCompletedOnBranch(projectId, { branch, ...scope }, options) {
      const completed = completedOnBranch(projectId, branch, options);
      return Promise.resolve(completed.filter((b) => inScope(b, scope)).slice(0, options.limit));
    },
    listNewestOnLine: (projectId, line) =>
      Promise.resolve(newestOnLine(newestFirst(projectId), line)),
    listSiblings: (build) => Promise.resolve(siblingsOf(newestFirst(build.projectId), build)),
    listRecentBranches(projectId) {
      const recent = newestFirst(projectId).slice(0, branchesFromBuilds);
      return Promise.resolve([...new Set(recent.map((b) => b.branch))].slice(0, maxBranches));
    },
  };
}

/** What says which build is a baseline, and which builds a commit's check shows. */
function baselineQueries(
  newestFirst: NewestFirst,
): Pick<
  ApiBuildRepository,
  | 'findLatestBaselineOnLine'
  | 'listNewestForSha'
  | 'listBaselineScopesOnBranch'
  | 'findBaselineForShas'
> {
  return {
    findLatestBaselineOnLine: (projectId, scope, line) =>
      Promise.resolve(latestBaselineOnLine(newestFirst(projectId), scope, line)),
    listNewestForSha: (projectId, scope, sha) =>
      Promise.resolve(
        newestPerDevice(newestFirst(projectId).filter((b) => inScope(b, scope) && b.sha === sha)),
      ),
    listBaselineScopesOnBranch(projectId, branch) {
      const found = newestFirst(projectId).filter(
        (b) => b.branch === branch && b.prNumber === null && canBeBaseline(b),
      );
      return Promise.resolve(
        firstOfEachScope(found).map(({ platform, target }) => ({ platform, target })),
      );
    },
    findBaselineForShas: (projectId, scope, shas) =>
      Promise.resolve(resolveBaseline(scope, shas, newestFirst(projectId))),
  };
}

/** The project-wide build reads of the builds double. */
export function buildQueries(builds: readonly BuildRecord[]) {
  const newestFirst: NewestFirst = (projectId) =>
    builds.filter((b) => b.projectId === projectId).sort((a, b) => b.number - a.number);
  return { ...listQueries(newestFirst), ...baselineQueries(newestFirst) };
}
