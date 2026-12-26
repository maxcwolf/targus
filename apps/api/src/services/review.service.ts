import {
  holdsBack,
  isReviewable,
  needsReview,
  TargusError,
  type ApproveAllResponse,
  type BuildStatusSummary,
  type BuildWithSummary,
  type ReviewDecision,
  type ReviewSnapshotResponse,
  type ReviewSnapshotsRequest,
  type ReviewSnapshotsResponse,
} from '@targus/core';

import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { requireBuildAccess } from './access.service.ts';
import { announceReview, type AnnounceDeps } from './announce.ts';
import { withSummary } from './build.service.ts';
import { awaitsResults } from './build-lifetime.ts';
import { syncCheckRun } from './check-run.ts';
import { addDenialReason } from './comment.service.ts';
import { commitDecision, type Committed } from './commit-decision.ts';
import type { ServiceDeps } from './deps.ts';
import { requireFeature } from './feature.service.ts';
import { passOnToLaterBuilds } from './later-builds.ts';
import type { Reviewer } from './principal.ts';
import { isIn, quarantineOf } from './quarantine.ts';
import { decisionOf, reviewAfter, type ReviewerDecision } from './review-approvals.ts';
import { requireNotSettled } from './take-back.ts';

type ReviewDeps = AnnounceDeps &
  Pick<ServiceDeps, 'approvals' | 'comments' | 'github' | 'memberships' | 'projects'>;

/** What accepting the changes of a run by itself needs. */
export type AcceptDeps = Omit<ReviewDeps, 'comments' | 'memberships' | 'projects'>;

/** A build under review, and its project. */
interface Reviewed {
  readonly build: BuildRecord;
  readonly project: Project;
}

/** A build the reviewer may review: readable, and no longer waiting on its results. */
async function requireReviewableBuild(
  deps: ReviewDeps,
  reviewer: Reviewer,
  buildId: string,
): Promise<Reviewed> {
  const access = await requireBuildAccess(deps, { kind: 'reviewer', reviewer }, buildId);
  if (awaitsResults(access.build)) {
    throw new TargusError('conflict', `build ${buildId} has no results yet`);
  }
  return access;
}

function requireReviewable(snapshots: readonly SnapshotRecord[]): void {
  if (snapshots.every(isReviewable)) return;
  throw new TargusError(
    'conflict',
    'only changed and new snapshots, and removals that need confirming, are reviewable',
  );
}

/**
 * What everything else learns of a committed decision: whoever asked to be told, GitHub, and the later
 * builds.
 */
async function announce(
  deps: ReviewDeps,
  project: Project,
  committed: Committed,
  decision: ReviewerDecision,
  reason?: string,
): Promise<void> {
  await announceReview(deps, project, committed, { by: decision.by, reason: reason ?? null });
  await Promise.all([
    syncCheckRun(deps, project, committed.build),
    passOnToLaterBuilds(deps, project, committed, decision),
  ]);
}

/** Answers a decision that changes nothing, after telling GitHub what it could not be told before. */
async function unchanged(
  deps: ReviewDeps,
  { build, project }: Reviewed,
): Promise<BuildWithSummary> {
  if (build.checkDueAt !== null) await syncCheckRun(deps, project, build);
  return withSummary(build);
}

/** What `reviewer` decides on one snapshot. An approval given before stays the first reviewer's. */
async function decisionOn(
  deps: ReviewDeps,
  { build, project }: Reviewed,
  reviewer: Reviewer,
  snapshot: SnapshotRecord,
  decision: ReviewDecision,
): Promise<ReviewerDecision> {
  const made = await decisionOf(deps, project, build, reviewer.user.login, decision, [snapshot]);
  const { review, reviewedBy, reviewedAt } = snapshot;
  if (review !== made.review || reviewedBy === null || reviewedAt === null) return made;
  return { ...made, reviewedBy, reviewedAt: new Date(reviewedAt) };
}

/**
 * `POST /api/snapshots/:id/review`. Approving records the hash-pair approval so later builds
 * carry it forward; denying or undoing withdraws that pair's approval. The approval changes in the
 * same write as the decision, so a decision that never commits leaves the approvals alone, and of two
 * decisions on one snapshot the later one's stands.
 *
 * Repeating a denial changes nothing. Repeating an approval records its pair again, which a denial in
 * another build may have withdrawn while this one stayed approved.
 */
export async function reviewSnapshot(
  deps: ReviewDeps,
  reviewer: Reviewer,
  snapshotId: string,
  decision: ReviewDecision,
  reason?: string,
): Promise<ReviewSnapshotResponse> {
  if (reason !== undefined) requireFeature(deps, 'comments');
  const snapshot = await deps.builds.findSnapshotById(snapshotId);
  if (snapshot === null) throw new TargusError('not_found', `no snapshot ${snapshotId}`);
  const reviewed = await requireReviewableBuild(deps, reviewer, snapshot.buildId);
  const { build, project } = reviewed;
  requireReviewable([snapshot]);
  const explain = () => addDenialReason(deps, reviewer, { build, snapshot }, reason);
  if (snapshot.review === reviewAfter[decision] && decision !== 'approve') {
    await explain();
    return { snapshot, ...(await unchanged(deps, reviewed)) };
  }

  const made = await decisionOn(deps, reviewed, reviewer, snapshot, decision);
  await requireNotSettled(deps, project, build, made, [snapshot]);
  const committed = await commitDecision(
    deps,
    project,
    build,
    (snapshots) => snapshots.filter((s) => s.id === snapshot.id),
    made,
  );
  try {
    await explain();
  } finally {
    // The denial stands without its reason, and sending both again only adds the reason.
    await announce(deps, project, committed, made, reason);
  }
  const [after = snapshot] = committed.decided;
  return { snapshot: after, ...withSummary(committed.build) };
}

/**
 * Approve what still waits on a build that was just stored, in the name of `reviewedBy`, as the run
 * asked with `autoAccept` (ADR 0058). Removals that wait for somebody to confirm them stay pending:
 * they are the sign of a run that found only a few of the stories (ADR 0056). So do quarantined ones,
 * as in `approveAll`, and what waits from an earlier build, which this run did not capture. The caller
 * sends the check of the build.
 */
export async function acceptChanges(
  deps: AcceptDeps,
  project: Project,
  build: BuildRecord,
  reviewedBy: string,
): Promise<BuildStatusSummary> {
  const made = await decisionOf(deps, project, build, reviewedBy, 'approve', []);
  const committed = await commitDecision(
    deps,
    project,
    build,
    (snapshots, isQuarantined) =>
      snapshots.filter(
        (s) =>
          needsReview(s.state) &&
          s.review === 'pending' &&
          s.skipReason === null &&
          !isQuarantined(s),
      ),
    made,
  );
  await passOnToLaterBuilds(deps, project, committed, made);
  return committed.summary;
}

/**
 * `POST /api/builds/:id/approve-all`: approve every reviewable snapshot pending when the request
 * reads the build, but not a quarantined one: accepting a flaky capture unseen would make it the
 * baseline (ADR 0061). One that another review decides before this one commits keeps that decision
 * and is counted in `skippedCount` (ADR 0026).
 */
export async function approveAll(
  deps: ReviewDeps,
  reviewer: Reviewer,
  buildId: string,
): Promise<ApproveAllResponse> {
  const reviewed = await requireReviewableBuild(deps, reviewer, buildId);
  const { build, project } = reviewed;
  // A removal that waits to be confirmed does so in quarantine too (ADR 0056).
  const pendingOf = (
    snapshots: readonly SnapshotRecord[],
    isQuarantined: (snapshot: SnapshotRecord) => boolean,
  ) =>
    snapshots.filter(
      (s) => isReviewable(s) && s.review === 'pending' && !(holdsBack(s) && isQuarantined(s)),
    );
  const quarantined = await quarantineOf(deps, build);
  const pending = pendingOf(await deps.builds.listSnapshots(build.id), isIn(quarantined));
  if (pending.length === 0) {
    return { ...(await unchanged(deps, reviewed)), approvedCount: 0, skippedCount: 0 };
  }
  const asked = new Set(pending.map((snapshot) => snapshot.id));

  const made = await decisionOf(deps, project, build, reviewer.user.login, 'approve', pending);
  const committed = await commitDecision(
    deps,
    project,
    build,
    (...read) => pendingOf(...read).filter((snapshot) => asked.has(snapshot.id)),
    made,
  );
  await announce(deps, project, committed, made);
  const approvedCount = committed.decided.length;
  return {
    ...withSummary(committed.build),
    approvedCount,
    skippedCount: asked.size - approvedCount,
  };
}

/**
 * `POST /api/builds/:id/review`: one decision on several snapshots of a build, as
 * `reviewSnapshot` makes it on one. Every id must be a reviewable snapshot of the build, or
 * nothing is written. One already decided that way is left as it was. One decided otherwise takes
 * this decision, unless the request says `onlyPending`: then the reviewer had not seen that decision,
 * so it stands and is counted in `skippedCount` (ADR 0059).
 */
export async function reviewSnapshots(
  deps: ReviewDeps,
  reviewer: Reviewer,
  buildId: string,
  { decision, snapshotIds, onlyPending }: ReviewSnapshotsRequest,
): Promise<ReviewSnapshotsResponse> {
  const reviewed = await requireReviewableBuild(deps, reviewer, buildId);
  const { build, project } = reviewed;
  const asked = new Set(snapshotIds);
  const named = (await deps.builds.listSnapshots(build.id)).filter((s) => asked.has(s.id));
  if (named.length !== asked.size) {
    throw new TargusError('not_found', `build ${build.id} does not have every snapshot named`);
  }
  requireReviewable(named);
  const differing = (snapshots: readonly SnapshotRecord[]) =>
    snapshots.filter((s) => asked.has(s.id) && s.review !== reviewAfter[decision]);
  const undecided = (snapshots: readonly SnapshotRecord[]) =>
    differing(snapshots).filter((snapshot) => !onlyPending || snapshot.review === 'pending');
  if (undecided(named).length === 0) {
    const skippedCount = differing(named).length;
    return { ...(await unchanged(deps, reviewed)), decidedCount: 0, skippedCount };
  }

  const made = await decisionOf(deps, project, build, reviewer.user.login, decision, named);
  await requireNotSettled(deps, project, build, made, undecided(named));
  const committed = await commitDecision(deps, project, build, undecided, made);
  await announce(deps, project, committed, made);
  return {
    ...withSummary(committed.build),
    decidedCount: committed.decided.length,
    skippedCount: differing(committed.snapshots).length,
  };
}
