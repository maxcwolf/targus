import type { SnapshotCounts } from './contracts/build-summary.ts';
import type { ReviewState, Snapshot, SnapshotState } from './contracts/snapshot.ts';

/** What a story became in a build. */
export interface SnapshotOutcome {
  readonly state: SnapshotState;
  readonly review: ReviewState;
}

/** The snapshot fields `buildStatus` folds over. */
export type CountedSnapshot = SnapshotOutcome &
  Pick<Snapshot, 'confirmRemoval'> & { readonly reviewedBy: string | null };

/** The review status of a captured build, as shown on the builds list. */
export type BuildReviewStatus = 'pending' | 'accepted' | 'denied' | 'passed' | 'failed';

/**
 * A build's status plus the matching GitHub check run conclusion (plan.md section 5.2):
 * `null` while the check run stays `in_progress`.
 */
export interface BuildStatusResult {
  readonly status: BuildReviewStatus;
  readonly conclusion: 'success' | 'failure' | null;
  /** Changes still waiting on a reviewer, for the "N changes awaiting review" summary. */
  readonly pendingCount: number;
  readonly deniedCount: number;
  /** Stories whose render errored; any one fails the build (ADR 0004, rule 6). */
  readonly errorCount: number;
}

/**
 * Everything `buildStatus` needs, as numbers: how many snapshots are in each state, and how
 * many of the reviewable ones are still pending or were denied. The API stores this on the
 * build row so the builds list never reads snapshots.
 */
export interface SnapshotTally {
  readonly counts: SnapshotCounts;
  readonly pendingCount: number;
  readonly deniedCount: number;
  /** How many of the removed stories are up to a reviewer, whatever was decided (`isReviewable`). */
  readonly removalsToConfirm: number;
}

export const emptyTally: SnapshotTally = {
  counts: {
    unchanged: 0,
    changed: 0,
    new: 0,
    removed: 0,
    unstable: 0,
    error: 0,
    skipped: 0,
    quarantined: 0,
  },
  pendingCount: 0,
  deniedCount: 0,
  removalsToConfirm: 0,
};

/**
 * The states a reviewer always decides on. `unchanged` needs nothing, `unstable` never blocks the
 * check (plan.md section 5.1), `error` fails the build without review, and `skipped` was not
 * captured. For `removed`, see `isReviewable`.
 */
export function needsReview(state: SnapshotState): boolean {
  return state === 'changed' || state === 'new';
}

/**
 * Whether a reviewer can decide on a snapshot: a `changed` or `new` story, or a `removed` one of a
 * build that lost most of its stories (`isMassRemoval`), which waits for somebody to confirm that.
 * Any other removal is stored `approved` by nobody. A build from before `confirmRemoval` shows by the
 * decision itself that there was one to make.
 */
export function isReviewable(snapshot: CountedSnapshot): boolean {
  const { state, review, reviewedBy, confirmRemoval } = snapshot;
  if (state === 'removed') return confirmRemoval || review !== 'approved' || reviewedBy !== null;
  return needsReview(state);
}

/**
 * Whether a snapshot holds the check back unless its story is quarantined, as an error does until the
 * story renders again.
 */
export function holdsBack({ state, review }: SnapshotOutcome): boolean {
  return state === 'error' || (needsReview(state) && review !== 'approved');
}

/** Whether a snapshot would hold the check back but for its story's quarantine. */
export function isSetAside(snapshot: Pick<Snapshot, 'state' | 'review' | 'quarantine'>): boolean {
  return snapshot.quarantine !== undefined && holdsBack(snapshot);
}

/**
 * Count a build's snapshots by state, and the ones a reviewer has to decide by review. A
 * quarantined story that would hold the check back is counted as `quarantined` and as nothing
 * else, so that it does not.
 */
export function tallySnapshots<T extends CountedSnapshot>(
  snapshots: readonly T[],
  isQuarantined: (snapshot: T) => boolean = () => false,
): SnapshotTally {
  const counts = { ...emptyTally.counts };
  let pendingCount = 0;
  let deniedCount = 0;
  let removalsToConfirm = 0;
  for (const snapshot of snapshots) {
    if (holdsBack(snapshot) && isQuarantined(snapshot)) {
      counts.quarantined += 1;
      continue;
    }
    counts[snapshot.state] += 1;
    if (!isReviewable(snapshot)) continue;
    if (snapshot.state === 'removed') removalsToConfirm += 1;
    if (snapshot.review === 'pending') pendingCount += 1;
    if (snapshot.review === 'denied') deniedCount += 1;
  }
  return { counts, pendingCount, deniedCount, removalsToConfirm };
}

/**
 * Whether a build that was `counted` like this says of its check what its snapshots say `now`. Only the
 * quarantine of a story changes that without a review, so a build that has none counted out, and
 * would have none, is right whatever its other numbers are.
 */
export function isCountedRight(
  counted: Omit<SnapshotTally, 'removalsToConfirm'>,
  now: SnapshotTally,
): boolean {
  if (counted.counts.quarantined === 0 && now.counts.quarantined === 0) return true;
  const states = ['quarantined', 'error', 'changed', 'new'] as const;
  return (
    states.every((state) => counted.counts[state] === now.counts[state]) &&
    counted.pendingCount === now.pendingCount &&
    counted.deniedCount === now.deniedCount
  );
}

/** One tally over several builds, as a commit's check needs that was built on several devices. */
export function sumTallies(tallies: readonly SnapshotTally[]): SnapshotTally {
  return tallies.reduce<SnapshotTally>((sum, tally) => {
    const states = Object.keys(sum.counts) as (keyof SnapshotCounts)[];
    const counts = Object.fromEntries(
      states.map((state) => [state, sum.counts[state] + tally.counts[state]]),
    ) as SnapshotCounts;
    return {
      counts,
      pendingCount: sum.pendingCount + tally.pendingCount,
      deniedCount: sum.deniedCount + tally.deniedCount,
      removalsToConfirm: sum.removalsToConfirm + tally.removalsToConfirm,
    };
  }, emptyTally);
}

/**
 * Fold a tally into a build status and check run conclusion:
 * any errored story fails the build outright; otherwise any denied change fails it as `denied`;
 * otherwise any pending change keeps it pending; otherwise it is `accepted` when a reviewer
 * approved something and `passed` when nothing needed review.
 */
export function buildStatusFromTally(tally: SnapshotTally): BuildStatusResult {
  const { pendingCount, deniedCount } = tally;
  const errorCount = tally.counts.error;
  const counts = { pendingCount, deniedCount, errorCount };

  if (errorCount > 0) return { status: 'failed', conclusion: 'failure', ...counts };
  if (deniedCount > 0) return { status: 'denied', conclusion: 'failure', ...counts };
  if (pendingCount > 0) return { status: 'pending', conclusion: null, ...counts };
  const reviewable = tally.counts.changed + tally.counts.new + tally.removalsToConfirm;
  const status = reviewable > 0 ? 'accepted' : 'passed';
  return { status, conclusion: 'success', ...counts };
}

/** `buildStatusFromTally` over the snapshots themselves. */
export function buildStatus(snapshots: readonly CountedSnapshot[]): BuildStatusResult {
  return buildStatusFromTally(tallySnapshots(snapshots));
}
