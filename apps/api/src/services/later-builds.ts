import { isReviewable } from '@targus/core';

import { failureReason } from '../logging/request-log.ts';
import type { ApprovalIdentity } from '../ports/approval-repository.ts';
import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { announceReview, type AnnounceDeps } from './announce.ts';
import { syncCheckRun } from './check-run.ts';
import { commitDecision, pairOf, type Committed } from './commit-decision.ts';
import type { ServiceDeps } from './deps.ts';
import { withLookalike, type ReviewerDecision } from './review-approvals.ts';

// A build that already has its results does not read the approvals again. So a review of an older
// build is passed on to the later ones that show the same change (ADR 0059), which then look as if
// they had come after it.

type LaterDeps = AnnounceDeps & Pick<ServiceDeps, 'github'>;

/**
 * How many later builds one review reaches, the newest first. Each costs several queries, and a
 * Worker may make only so many in a request. Any older one has been replaced by a newer.
 */
const maxLaterBuilds = 5;

/** How many of their snapshots are read, so that a project with many open builds costs no more. */
const maxLaterSnapshots = 3000;

const keyOf = ({ storyId, variant, fromHash, toHash }: ApprovalIdentity): string =>
  JSON.stringify([storyId, variant, fromHash, toHash]);

/** What happens to snapshots of later builds: from which review to which, and to which of them. */
interface PassedOn {
  readonly pairs: readonly ApprovalIdentity[];
  readonly from: 'pending' | 'approved';
  readonly to: 'pending' | 'approved';
  readonly isAffected: (build: BuildRecord, snapshot: SnapshotRecord) => boolean;
}

/** Whether a snapshot shows one of the changes `pairs` are about. */
function showsOneOf(pairs: readonly ApprovalIdentity[]): (snapshot: SnapshotRecord) => boolean {
  const keys = new Set(pairs.map(keyOf));
  return (snapshot) =>
    (snapshot.imageHash !== null || snapshot.state === 'removed') &&
    keys.has(keyOf(pairOf('', snapshot)));
}

/** An approval reaches the snapshots nobody has decided yet, never a denied one. */
function approvalFrom({ approvals }: Committed): PassedOn {
  const pairs = approvals.record.map(({ approval }) => approval);
  const isShown = showsOneOf(pairs);
  return {
    pairs,
    from: 'pending',
    to: 'approved',
    isAffected: (_build, snapshot) =>
      snapshot.review === 'pending' && isReviewable(snapshot) && isShown(snapshot),
  };
}

/** A withdrawn approval is taken from the snapshots that have it only from an earlier build. */
function withdrawalFrom(
  { approvals }: Committed,
  known: NonNullable<ReviewerDecision['known']>,
): PassedOn {
  const pairs = approvals.withdraw;
  const isShown = showsOneOf(pairs);
  return {
    pairs,
    from: 'approved',
    to: 'pending',
    isAffected: (build, snapshot) =>
      snapshot.review === 'approved' &&
      snapshot.reviewedBy === null &&
      isReviewable(snapshot) &&
      withLookalike(known, build, snapshot).some(isShown),
  };
}

/** What passing the review on to `build` changed. */
function passOnTo(
  deps: LaterDeps,
  project: Project,
  build: BuildRecord,
  { to, isAffected }: PassedOn,
): Promise<Committed> {
  return commitDecision(
    deps,
    project,
    build,
    (snapshots) => snapshots.filter((snapshot) => isAffected(build, snapshot)),
    {
      review: to,
      reviewedBy: null,
      reviewedAt: null,
      approvals: () => ({ record: [], withdraw: [] }),
    },
  );
}

/** The later builds with a snapshot the review is to be passed on to, newest first. */
async function affectedBuilds(
  deps: LaterDeps,
  project: Project,
  { number }: BuildRecord,
  { pairs, from, isAffected }: PassedOn,
): Promise<BuildRecord[]> {
  const storyIds = [...new Set(pairs.map(({ storyId }) => storyId))];
  const later = await deps.builds.listLaterSnapshots(
    project.id,
    number,
    storyIds,
    from,
    maxLaterSnapshots,
  );
  const affected = later.filter(({ build, snapshot }) => isAffected(build, snapshot));
  return [...new Map(affected.map(({ build }) => [build.id, build])).values()];
}

/** What `call` resolves to, or `otherwise` when it fails, which is logged. */
async function orLogged<T>(deps: LaterDeps, otherwise: T, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    deps.log.warn('review_not_passed_on', { reason: failureReason(error) });
    return otherwise;
  }
}

/**
 * Pass a committed review on to the later builds of the project. Best effort: the review itself is
 * stored, so a later build that cannot be changed is logged, and goes on asking for its own. All of
 * them are changed before GitHub is told of any: it may answer slowly, and a second review of the
 * same change must not get in between.
 */
export async function passOnToLaterBuilds(
  deps: LaterDeps,
  project: Project,
  committed: Committed,
  { by, known }: ReviewerDecision,
): Promise<void> {
  const passed = known === null ? approvalFrom(committed) : withdrawalFrom(committed, known);
  if (passed.pairs.length === 0) return;
  const affected = await orLogged(deps, [], () =>
    affectedBuilds(deps, project, committed.build, passed),
  );
  const changed: Committed[] = [];
  for (const build of affected.slice(0, maxLaterBuilds)) {
    const after = await orLogged(deps, null, () => passOnTo(deps, project, build, passed));
    if (after !== null) changed.push(after);
  }
  await Promise.all(changed.map((later) => announceReview(deps, project, later, { by })));
  await Promise.all(changed.map(({ build }) => syncCheckRun(deps, project, build)));
}
