import { isReviewable } from '@targus/core';

import { failureReason } from '../logging/request-log.ts';
import type { ApprovalIdentity } from '../ports/approval-repository.ts';
import type { BuildRecord, SnapshotRecord, StoryHistoryRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { announceReview, type AnnounceDeps } from './announce.ts';
import { syncCheckRun } from './check-run.ts';
import { commitDecision, pairOf, type Committed } from './commit-decision.ts';
import type { ServiceDeps } from './deps.ts';
import { lineOf } from './history.service.ts';
import { asApprovable, withLookalike, type ReviewerDecision } from './review-approvals.ts';

// A build that already has its results does not read the approvals again. So a review of an older
// build is passed on to the later ones that show the same change (ADR 0059), which then look as if
// they had come after it.

type LaterDeps = AnnounceDeps & Pick<ServiceDeps, 'github'>;

/**
 * How many later builds one review changes at once. Each costs a few queries and calls to GitHub, of
 * which a Worker on the free plan may make 50 in a request. The rest are owed (`oweReview`).
 */
const maxLaterBuilds = 10;

/** How many of their snapshots are read, so that a project with many open builds costs no more. */
const maxLaterSnapshots = 3000;

const keyOf = ({ storyId, variant, fromHash, toHash }: ApprovalIdentity): string =>
  JSON.stringify([storyId, variant, fromHash, toHash]);

/** What happens to snapshots of later builds: from which review to which, and to which of them. */
export interface PassedOn {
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
      snapshot.review === 'pending' &&
      isReviewable(snapshot) &&
      asApprovable(snapshot).some(isShown),
  };
}

/**
 * A withdrawn approval is taken from the snapshots that have it only from an earlier build, unless
 * another approval covers them: of the capture itself, or of the image it looks like.
 */
export function withdrawalFrom(
  { approvals }: Pick<Committed, 'approvals'>,
  known: NonNullable<ReviewerDecision['known']>,
): PassedOn {
  const pairs = approvals.withdraw;
  const isWithdrawn = showsOneOf(pairs);
  const withdrawn = new Set(pairs.map(keyOf));
  const left = [...known.values()].flat().filter((approval) => !withdrawn.has(keyOf(approval)));
  const isStillApproved = showsOneOf(left);
  return {
    pairs,
    from: 'approved',
    to: 'pending',
    isAffected: (build, snapshot) => {
      const { review, reviewedBy } = snapshot;
      if (review !== 'approved' || reviewedBy !== null || !isReviewable(snapshot)) return false;
      const covered = withLookalike(known, build, snapshot);
      return covered.some(isWithdrawn) && !covered.some(isStillApproved);
    },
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

/** The snapshots of later builds the review is to be passed on to, the newest build's first. */
export async function affectedLater(
  deps: Pick<LaterDeps, 'builds' | 'log'>,
  project: Project,
  { number }: BuildRecord,
  { pairs, from, isAffected }: PassedOn,
): Promise<StoryHistoryRecord[]> {
  const storyIds = [...new Set(pairs.map(({ storyId }) => storyId))];
  const later = await deps.builds.listLaterSnapshots(
    project.id,
    number,
    storyIds,
    from,
    maxLaterSnapshots,
  );
  if (later.length === maxLaterSnapshots) {
    deps.log.warn('review_not_passed_on', { reason: 'more later snapshots than are read' });
  }
  return later.filter(({ build, snapshot }) => isAffected(build, snapshot));
}

/**
 * The builds of `affected`, newest first, but before any other the newest of each branch or pull
 * request, target and device: those are the ones whose checks somebody waits for.
 */
function mostNeededFirst(affected: readonly StoryHistoryRecord[]): BuildRecord[] {
  const builds = [...new Map(affected.map(({ build }) => [build.id, build])).values()];
  const newestOfLine = new Set(
    builds.filter((build, i) => builds.findIndex((b) => lineOf(b) === lineOf(build)) === i),
  );
  return [...newestOfLine, ...builds.filter((build) => !newestOfLine.has(build))];
}

/**
 * Leave a review to be passed on later to `builds`, by marking their checks as due: whoever sends such
 * a check brings the reviews of the build up to date first (check-repair.ts).
 */
async function oweReview(deps: LaterDeps, builds: readonly BuildRecord[]): Promise<void> {
  if (builds.length === 0) return;
  deps.log.warn('review_passed_on_later', { builds: builds.length });
  await deps.builds.setCheckDue(
    builds.map(({ id }) => id),
    deps.clock.now(),
  );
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
 * stored, so a later build that cannot be changed now is logged, and is owed the review. All of them
 * are changed before GitHub is told of any: it may answer slowly, and a second review of the same
 * change must not get in between.
 */
export async function passOnToLaterBuilds(
  deps: LaterDeps,
  project: Project,
  committed: Committed,
  { by, known }: ReviewerDecision,
): Promise<void> {
  const passed = known === null ? approvalFrom(committed) : withdrawalFrom(committed, known);
  if (passed.pairs.length === 0) return;
  const later = await orLogged(deps, [], () =>
    affectedLater(deps, project, committed.build, passed),
  );
  const builds = mostNeededFirst(later);
  const owed = builds.slice(maxLaterBuilds);
  const changed: Committed[] = [];
  for (const build of builds.slice(0, maxLaterBuilds)) {
    const after = await orLogged(deps, null, () => passOnTo(deps, project, build, passed));
    if (after === null) owed.push(build);
    else changed.push(after);
  }
  await orLogged(deps, undefined, () => oweReview(deps, owed));
  await Promise.all(changed.map((to) => announceReview(deps, project, to, { by })));
  await Promise.all(changed.map(({ build }) => syncCheckRun(deps, project, build)));
}
