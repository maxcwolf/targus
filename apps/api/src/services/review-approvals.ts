import { approvedImagesFrom, type ReviewDecision, type ReviewState } from '@targus/core';

import type { ApprovalIdentity } from '../ports/approval-repository.ts';
import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { loadApprovals, type ApprovalsByStory } from './accepted-images.ts';
import { pairOf, type Decision } from './commit-decision.ts';
import type { ServiceDeps } from './deps.ts';
import { storyKey } from './quarantine.ts';

// Which approvals a reviewer's decision records or withdraws (ADR 0026, ADR 0056).

type ApprovalDeps = Pick<ServiceDeps, 'approvals' | 'builds' | 'clock' | 'ids'>;

/** A reviewer's decision, with the approvals of the changes it is about as they were before it. */
export interface ReviewerDecision extends Decision {
  /** The login of whoever decides, also when they take a decision back. */
  readonly by: string;
  /** Null for an approval, which does not depend on them. */
  readonly known: ApprovalsByStory | null;
}

/**
 * The approval pairs a decision on a snapshot of `build` is about. When the baseline is not a build
 * of the default branch (the fallback of `findBaseline`), the default branch has no baseline to move
 * from: the same image will be `new` there, so a changed story is decided as a new one as well.
 */
async function pairsOf(
  deps: ApprovalDeps,
  project: Project,
  build: BuildRecord,
): Promise<(snapshot: SnapshotRecord) => ApprovalIdentity[]> {
  const { baselineBuildId } = build;
  const baseline = baselineBuildId === null ? null : await deps.builds.findAnyById(baselineBuildId);
  const isAccepted =
    baseline === null || (baseline.branch === project.defaultBranch && baseline.prNumber === null);
  return (snapshot) => {
    const pair = pairOf(project.id, snapshot);
    const isNewThere = !isAccepted && snapshot.state === 'changed';
    return isNewThere ? [pair, { ...pair, fromHash: null }] : [pair];
  };
}

/**
 * The snapshot, and as the approved image it was found to look like when its results came. An approval
 * of either covers it (ADR 0056).
 */
export function asApprovable(snapshot: SnapshotRecord): SnapshotRecord[] {
  const { matchedApprovalHash: imageHash } = snapshot;
  return imageHash === null ? [snapshot] : [snapshot, { ...snapshot, imageHash }];
}

/**
 * `asApprovable`, also for a build from before the image a capture passed as was stored. There, an
 * approval nobody gave on the build, of a capture that is only nearly an approved image, came from the
 * one image such a build was offered: the one approved last when it was opened. Withdrawing the
 * approval of the capture must withdraw that one too, or the next capture passes by it again.
 */
export function withLookalike(
  known: ApprovalsByStory,
  build: BuildRecord,
  snapshot: SnapshotRecord,
): SnapshotRecord[] {
  if (snapshot.matchedApprovalHash !== null) return asApprovable(snapshot);
  const { review, reviewedBy, baselineHash } = snapshot;
  const isCarried = review === 'approved' && reviewedBy === null;
  if (snapshot.state === 'removed' || !isCarried) return [snapshot];
  const ofStory = known.get(storyKey(snapshot)) ?? [];
  const isExact = ofStory.some(
    (approval) => approval.fromHash === baselineHash && approval.toHash === snapshot.imageHash,
  );
  if (isExact) return [snapshot];
  const offered = ofStory.filter((approval) => approval.approvedAt <= build.createdAt);
  const imageHash = approvedImagesFrom(offered, baselineHash).at(-1);
  return imageHash === undefined ? [snapshot] : [snapshot, { ...snapshot, imageHash }];
}

/** The review a decision leaves a snapshot with. */
export const reviewAfter: Readonly<Record<ReviewDecision, ReviewState>> = {
  approve: 'approved',
  deny: 'denied',
  undo: 'pending',
};

/**
 * What the reviewer called `login` decides on some of the `asked` snapshots of `build`, with its
 * approvals. Approving records the pairs of each decided snapshot, so later builds carry it forward; denying and undoing withdraw them.
 */
export async function decisionOf(
  deps: ApprovalDeps,
  project: Project,
  build: BuildRecord,
  login: string,
  decision: ReviewDecision,
  asked: readonly SnapshotRecord[],
): Promise<ReviewerDecision> {
  const pairs = await pairsOf(deps, project, build);
  const review = reviewAfter[decision];
  const now = deps.clock.now();
  if (decision === 'approve') {
    const by = { approvedBy: login, approvedAt: now.toISOString() };
    const record = (decided: readonly SnapshotRecord[]) =>
      decided.flatMap(pairs).map((pair) => ({ id: deps.ids.next(), approval: { ...pair, ...by } }));
    return {
      by: login,
      review,
      reviewedBy: login,
      reviewedAt: now,
      known: null,
      approvals: (decided) => ({ record: record(decided), withdraw: [] }),
    };
  }
  const known = await loadApprovals(deps, project.id, asked.flatMap(pairs));
  const isUndo = decision === 'undo';
  // Undoing a denial leaves an approval of the change alone: somebody gave it since.
  const withdrawnOf = (decided: readonly SnapshotRecord[]) =>
    isUndo ? decided.filter((snapshot) => snapshot.review === 'approved') : decided;
  return {
    by: login,
    review,
    reviewedBy: isUndo ? null : login,
    reviewedAt: isUndo ? null : now,
    known,
    approvals: (decided) => ({
      record: [],
      withdraw: withdrawnOf(decided)
        .flatMap((snapshot) => withLookalike(known, build, snapshot))
        .flatMap(pairs),
    }),
  };
}
