import type { BuildRecord } from './build-repository.ts';
import { isSameCapture } from './newest-per-device.ts';

/** Whether two builds are of one branch or pull request, on one platform and target. */
function isOnLineOf(a: BuildRecord, b: BuildRecord): boolean {
  return (
    a.platform === b.platform &&
    a.target === b.target &&
    a.branch === b.branch &&
    a.prNumber === b.prNumber
  );
}

/**
 * What `ApiBuildRepository.findNewerOnLine` finds among `builds`, a project's from newest to oldest:
 * the build that replaced `build`. One of a commit that was built before it is a repeat.
 */
export function newerOnLine(
  builds: readonly BuildRecord[],
  build: BuildRecord,
): BuildRecord | undefined {
  const onLine = builds.filter((other) => isOnLineOf(other, build));
  const builtBefore = new Set(
    onLine.filter(({ number }) => number < build.number).map(({ sha }) => sha),
  );
  return onLine.find(
    (other) =>
      other.number > build.number &&
      other.status !== 'in_progress' &&
      other.abandonedAt === null &&
      (other.sha === build.sha ? isSameCapture(other, build) : !builtBefore.has(other.sha)),
  );
}
