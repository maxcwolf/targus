import type { SnapshotTally } from '../build-status.ts';
import { baselineBuildStatuses, type Build, type BuildStatus } from '../contracts/build.ts';

/**
 * What keeps one line of builds apart from another: baselines, the library and the check are per
 * platform and target. The device is not part of it, so a new phone keeps its baselines (ADR 0056).
 */
export type BuildScope = Pick<Build, 'platform' | 'target'>;

/** The build fields baseline resolution reads. */
export type BaselineCandidate = Pick<
  Build,
  | 'id'
  | 'sha'
  | 'status'
  | 'createdAt'
  | 'platform'
  | 'target'
  | 'baselineBuildId'
  | 'abandonedAt'
  | 'prunedAt'
  | 'partial'
> & { readonly tally: SnapshotTally };

const signedOffStatuses: ReadonlySet<BuildStatus> = new Set<BuildStatus>(baselineBuildStatuses);

/**
 * The shas to search for a baseline, nearest first (plan.md section 6, rule 1): the merge base,
 * then its first-parent ancestors as the CLI sent them, without duplicates. Empty without a merge
 * base (a branch unrelated to the default branch).
 */
export function baselineShaOrder(
  mergeBaseSha: string | null,
  ancestors: readonly string[],
): string[] {
  if (mergeBaseSha === null) return [];
  return [...new Set([mergeBaseSha, ...ancestors])];
}

/**
 * Whether later builds may be compared with this one (ADR 0056). The build need not be signed off:
 * `acceptedImageHash` decides story by story, so one story that errored, was denied or waits for a
 * review keeps the image it had and does not hold the others back. What a build must have is
 * something accepted: it is signed off, or it was itself compared with a baseline, whose images its
 * undecided stories keep, or a reviewer approved some of its new stories. A build without results
 * never is a baseline, nor one whose unchanged stories were deleted (ADR 0060): they would all look
 * new.
 */
export function canBeBaseline(build: BaselineCandidate): boolean {
  if (build.status === 'in_progress' || build.abandonedAt !== null) return false;
  if (build.prunedAt !== null) return false;
  if (signedOffStatuses.has(build.status) || build.baselineBuildId !== null) return true;
  const { counts, pendingCount, deniedCount } = build.tally;
  return counts.changed + counts.new - pendingCount - deniedCount > 0;
}

/**
 * Of two builds of one commit, the better baseline: a whole build before a partial one, whose
 * skipped stories only have the images of an earlier commit, then a signed-off build, then the
 * most recent.
 */
function isBetter(a: BaselineCandidate, b: BaselineCandidate): boolean {
  if (a.partial !== b.partial) return b.partial;
  const signedOff = signedOffStatuses.has(a.status);
  if (signedOff !== signedOffStatuses.has(b.status)) return signedOff;
  const byTime = Date.parse(a.createdAt) - Date.parse(b.createdAt);
  return byTime === 0 ? a.id > b.id : byTime > 0;
}

/**
 * Pick the baseline build of a build of `scope` (plan.md section 6, rule 1, and ADR 0056): the best
 * candidate on the earliest sha of `shaOrder` that has any, or `null` when none has.
 *
 * `BuildRepository.findBaselineForShas` is the database-side equivalent and must agree with this
 * function; `baselineResolutionCases` is the shared table both are tested against.
 */
export function resolveBaseline<T extends BaselineCandidate>(
  scope: BuildScope,
  shaOrder: readonly string[],
  candidates: readonly T[],
): T | null {
  const eligible = candidates.filter(
    (candidate) =>
      candidate.platform === scope.platform &&
      candidate.target === scope.target &&
      canBeBaseline(candidate),
  );
  for (const sha of shaOrder) {
    const best = eligible
      .filter((candidate) => candidate.sha === sha)
      .reduce<T | null>(
        (chosen, candidate) =>
          chosen === null || isBetter(candidate, chosen) ? candidate : chosen,
        null,
      );
    if (best !== null) return best;
  }
  return null;
}
