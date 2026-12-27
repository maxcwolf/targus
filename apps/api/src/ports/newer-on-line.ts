import type { BuildRecord } from './build-repository.ts';
import { replaces } from './newest-per-device.ts';

/**
 * Whether the later build `next` goes on from `build`: it is of the same branch, platform and target,
 * and of the same pull request, or the first builds of the branch had none yet. A build of the default
 * branch, which `trigger` tells, never leads to a pull request, as that is from a fork's `main`.
 *
 * What is looked for across the two is what reviewers said and which build to review. A baseline is
 * not: there the line of a build is its own pull request alone (`BuildLine`).
 */
function goesOnFrom(next: BuildRecord, build: BuildRecord): boolean {
  return (
    next.platform === build.platform &&
    next.target === build.target &&
    next.branch === build.branch &&
    (next.prNumber === build.prNumber || (build.prNumber === null && build.trigger === 'pr'))
  );
}

/** The builds before `build` that it goes on from. */
export function earlierOnLine(builds: readonly BuildRecord[], build: BuildRecord): BuildRecord[] {
  return builds.filter((other) => other.number < build.number && goesOnFrom(build, other));
}

/**
 * What `ApiBuildRepository.findNewerOnLine` finds among `builds`, a project's from newest to oldest:
 * the build that replaced `build`. One of a commit that was built before it is a repeat.
 */
export function newerOnLine(
  builds: readonly BuildRecord[],
  build: BuildRecord,
): BuildRecord | undefined {
  const builtBefore = new Set(earlierOnLine(builds, build).map(({ sha }) => sha));
  return builds.find(
    (other) =>
      other.number > build.number &&
      goesOnFrom(other, build) &&
      other.status !== 'in_progress' &&
      other.abandonedAt === null &&
      (other.sha === build.sha ? replaces(other, build) : !builtBefore.has(other.sha)),
  );
}
