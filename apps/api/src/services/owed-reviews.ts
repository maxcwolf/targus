import { isReviewable, type Approval } from '@targus/core';

import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { loadApprovals, type ApprovalsByStory } from './accepted-images.ts';
import { announceRecount, announceReview, type AnnounceDeps } from './announce.ts';
import { awaitsResults } from './build-lifetime.ts';
import { commitDecision, pairOf } from './commit-decision.ts';
import type { ServiceDeps } from './deps.ts';
import { storyKey } from './quarantine.ts';
import { asApprovable } from './review-approvals.ts';

// A review changes only so many later builds at once and owes it to the others (later-builds.ts). What
// it left for them is worked out from the approvals as they are now, so nothing but the due check has
// to be remembered (ADR 0059).

export type OwedDeps = AnnounceDeps & Pick<ServiceDeps, 'approvals'>;

/**
 * The approval of the change `snapshot` shows, or of the one it passed for. A build from before that
 * image was stored may have had another, but a guess (`withLookalike`) must not keep a review.
 */
function approvalOf(
  known: ApprovalsByStory,
  { id }: Project,
  snapshot: SnapshotRecord,
): Approval | undefined {
  const ofStory = known.get(storyKey(snapshot)) ?? [];
  const pairs = asApprovable(snapshot).map((s) => pairOf(id, s));
  return ofStory.find((approval) =>
    pairs.some((pair) => approval.fromHash === pair.fromHash && approval.toHash === pair.toHash),
  );
}

const unsigned = {
  reviewedBy: null,
  reviewedAt: null,
  approvals: () => ({ record: [], withdraw: [] }),
};

/** Whether the story may have its review from another build only: nobody decided it in this one. */
const isOpen = (snapshot: SnapshotRecord): boolean =>
  isReviewable(snapshot) && snapshot.review !== 'denied' && snapshot.reviewedBy === null;

/**
 * `build` with every story nobody decided in it reviewed as the approvals of the project say: approved
 * when its change is, else waiting. What somebody decided there stays.
 */
export async function applyOwedReviews(
  deps: OwedDeps,
  project: Project,
  build: BuildRecord,
): Promise<BuildRecord> {
  if (awaitsResults(build)) return build;
  const open = (await deps.builds.listSnapshots(build.id)).filter(isOpen);
  const changes = open.map((snapshot) => pairOf(project.id, snapshot));
  const known = await loadApprovals(deps, project.id, changes);
  const isOwed = (review: 'approved' | 'pending') => (snapshot: SnapshotRecord) =>
    isOpen(snapshot) &&
    snapshot.review !== review &&
    (approvalOf(known, project, snapshot) !== undefined) === (review === 'approved');
  const take = (from: BuildRecord, review: 'approved' | 'pending') =>
    commitDecision(deps, project, from, (all) => all.filter(isOwed(review)), {
      review,
      ...unsigned,
    });

  let current = build;
  if (open.some(isOwed('pending'))) {
    const committed = await take(current, 'pending');
    await announceRecount(deps, project, committed);
    current = committed.build;
  }
  const approved = open.filter(isOwed('approved'));
  const by = approved.map((s) => approvalOf(known, project, s)?.approvedBy).at(-1);
  if (by !== undefined) {
    const committed = await take(current, 'approved');
    await announceReview(deps, project, committed, { by });
    current = committed.build;
  }
  return current;
}
