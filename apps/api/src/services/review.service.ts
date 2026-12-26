import {
  approvedImageFrom,
  isReviewable,
  needsReview,
  TargusError,
  type ApproveAllResponse,
  type BuildStatusSummary,
  type ReviewDecision,
  type ReviewSnapshotResponse,
  type ReviewSnapshotsRequest,
  type ReviewSnapshotsResponse,
  type ReviewState,
} from '@targus/core';

import type { ApprovalIdentity } from '../ports/approval-repository.ts';
import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { loadApprovals } from './accepted-images.ts';
import { requireBuildAccess } from './access.service.ts';
import { withSummary } from './build.service.ts';
import { syncCheckRun } from './check-run.ts';
import { commitDecision, pairOf, type Decision } from './commit-decision.ts';
import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';
import { storyKey } from './quarantine.ts';

type ReviewDeps = Pick<
  ServiceDeps,
  | 'approvals'
  | 'builds'
  | 'clock'
  | 'config'
  | 'github'
  | 'ids'
  | 'log'
  | 'memberships'
  | 'projects'
  | 'quarantine'
>;

/** What a decision needs once somebody was allowed to make it. */
type DecidingDeps = Pick<ServiceDeps, 'approvals' | 'builds' | 'clock' | 'ids' | 'quarantine'>;

/** A build the reviewer may review: readable, and no longer waiting on its results. */
async function requireReviewableBuild(
  deps: ReviewDeps,
  reviewer: Reviewer,
  buildId: string,
): Promise<{ build: BuildRecord; project: Project }> {
  const access = await requireBuildAccess(deps, { kind: 'reviewer', reviewer }, buildId);
  if (access.build.status === 'in_progress') {
    throw new TargusError('conflict', `build ${buildId} has no results yet`);
  }
  return access;
}

/** A reviewer's decision, of which the approvals it changes are worked out here. */
type Made = Pick<Decision, 'review'> & { readonly reviewedBy: string; readonly reviewedAt: Date };

/**
 * The approval pairs a decision on a snapshot of `build` is about. When the baseline is not a build
 * of the default branch (the fallback of `findBaseline`), the default branch has no baseline to move
 * from: the same image will be `new` there, so a changed story is decided as a new one as well.
 */
async function pairsOf(
  deps: Pick<ServiceDeps, 'builds'>,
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
 * The snapshot as the approved image it passed for: an approval nobody gave on this build, of a
 * capture that is only nearly the approved image, came from the image `POST /api/builds` offered
 * for the story, the one approved last when the build was opened (ADR 0056). Denying the capture
 * must withdraw that approval too, or the next capture passes by it again.
 */
async function lookalikesOf(
  deps: Pick<ServiceDeps, 'approvals'>,
  build: BuildRecord,
): Promise<(snapshot: SnapshotRecord) => SnapshotRecord[]> {
  const approvals = await loadApprovals(deps, build.projectId);
  return (snapshot) => {
    const { review, reviewedBy, baselineHash } = snapshot;
    if (snapshot.state === 'removed' || review !== 'approved' || reviewedBy !== null) return [];
    const known = approvals.get(storyKey(snapshot)) ?? [];
    if (known.some((a) => a.fromHash === baselineHash && a.toHash === snapshot.imageHash))
      return [];
    const offered = known.filter((approval) => approval.approvedAt <= build.createdAt);
    const imageHash = approvedImageFrom(offered, baselineHash);
    return imageHash === null ? [] : [{ ...snapshot, imageHash }];
  };
}

/**
 * The decision with its approvals. Approving records the pairs of each decided snapshot, so later
 * builds carry it forward; denying withdraws them.
 */
async function deciding(
  deps: DecidingDeps,
  project: Project,
  build: BuildRecord,
  made: Made,
): Promise<Decision> {
  const pairs = await pairsOf(deps, project, build);
  if (made.review !== 'approved') {
    const lookalikes = await lookalikesOf(deps, build);
    const withdraw = (decided: readonly SnapshotRecord[]) =>
      decided.flatMap((snapshot) => [snapshot, ...lookalikes(snapshot)].flatMap(pairs));
    return { ...made, approvals: (decided) => ({ record: [], withdraw: withdraw(decided) }) };
  }
  const by = { approvedBy: made.reviewedBy, approvedAt: made.reviewedAt.toISOString() };
  return {
    ...made,
    approvals: (decided) => {
      const record = decided.flatMap(pairs).map((pair) => ({
        id: deps.ids.next(),
        approval: { ...pair, ...by },
      }));
      return { record, withdraw: [] };
    },
  };
}

function requireReviewable(snapshots: readonly SnapshotRecord[]): void {
  if (snapshots.every(isReviewable)) return;
  throw new TargusError(
    'conflict',
    'only changed and new snapshots, and removals that need confirming, are reviewable',
  );
}

/**
 * `POST /api/snapshots/:id/review`. Approving records the hash-pair approval so later builds
 * carry it forward; denying withdraws that pair's approval. Repeating a decision is a no-op.
 * The approval changes in the same write as the decision, so a decision that never commits
 * leaves the approvals alone, and of two decisions on one snapshot the later one's stands.
 */
export async function reviewSnapshot(
  deps: ReviewDeps,
  reviewer: Reviewer,
  snapshotId: string,
  decision: ReviewDecision,
): Promise<ReviewSnapshotResponse> {
  const snapshot = await deps.builds.findSnapshotById(snapshotId);
  if (snapshot === null) throw new TargusError('not_found', `no snapshot ${snapshotId}`);
  const { build, project } = await requireReviewableBuild(deps, reviewer, snapshot.buildId);
  requireReviewable([snapshot]);
  const review: ReviewState = decision === 'approve' ? 'approved' : 'denied';
  if (snapshot.review === review) return { snapshot, ...withSummary(build) };

  const made = { review, reviewedBy: reviewer.user.login, reviewedAt: deps.clock.now() };
  const committed = await commitDecision(
    deps,
    build,
    (snapshots) => snapshots.filter((s) => s.id === snapshot.id),
    await deciding(deps, project, build, made),
  );
  await syncCheckRun(deps, project, committed.build);
  const [reviewed = snapshot] = committed.decided;
  return { snapshot: reviewed, ...withSummary(committed.build) };
}

/**
 * Approve what still waits on a build that was just stored, in the name of `reviewedBy`, as the run
 * asked with `autoAccept` (ADR 0058). Removals that wait for somebody to confirm them stay pending:
 * they are the sign of a run that found only a few of the stories (ADR 0056).
 */
export async function acceptChanges(
  deps: DecidingDeps,
  project: Project,
  build: BuildRecord,
  reviewedBy: string,
): Promise<BuildStatusSummary> {
  const made = { review: 'approved' as const, reviewedBy, reviewedAt: deps.clock.now() };
  const committed = await commitDecision(
    deps,
    build,
    (snapshots) => snapshots.filter((s) => needsReview(s.state) && s.review === 'pending'),
    await deciding(deps, project, build, made),
  );
  return committed.summary;
}

/**
 * `POST /api/builds/:id/approve-all`: approve every reviewable snapshot pending when the request
 * reads the build. One that another review decides before this one commits keeps that decision
 * and is counted in `skippedCount` (ADR 0026).
 */
export async function approveAll(
  deps: ReviewDeps,
  reviewer: Reviewer,
  buildId: string,
): Promise<ApproveAllResponse> {
  const { build, project } = await requireReviewableBuild(deps, reviewer, buildId);
  const pendingOf = (snapshots: readonly SnapshotRecord[]) =>
    snapshots.filter((snapshot) => isReviewable(snapshot) && snapshot.review === 'pending');
  const pending = pendingOf(await deps.builds.listSnapshots(build.id));
  if (pending.length === 0) return { ...withSummary(build), approvedCount: 0, skippedCount: 0 };
  const asked = new Set(pending.map((snapshot) => snapshot.id));

  const made = {
    review: 'approved' as const,
    reviewedBy: reviewer.user.login,
    reviewedAt: deps.clock.now(),
  };
  const committed = await commitDecision(
    deps,
    build,
    (snapshots) => pendingOf(snapshots).filter((snapshot) => asked.has(snapshot.id)),
    await deciding(deps, project, build, made),
  );
  await syncCheckRun(deps, project, committed.build);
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
 * nothing is written. One already decided that way is left as it was; any other takes this
 * decision, whoever decided it before, since the later decision stands.
 */
export async function reviewSnapshots(
  deps: ReviewDeps,
  reviewer: Reviewer,
  buildId: string,
  request: ReviewSnapshotsRequest,
): Promise<ReviewSnapshotsResponse> {
  const { build, project } = await requireReviewableBuild(deps, reviewer, buildId);
  const asked = new Set(request.snapshotIds);
  const named = (await deps.builds.listSnapshots(build.id)).filter((s) => asked.has(s.id));
  if (named.length !== asked.size) {
    throw new TargusError('not_found', `build ${build.id} does not have every snapshot named`);
  }
  requireReviewable(named);
  const review: ReviewState = request.decision === 'approve' ? 'approved' : 'denied';
  const undecided = (snapshots: readonly SnapshotRecord[]) =>
    snapshots.filter((snapshot) => asked.has(snapshot.id) && snapshot.review !== review);
  if (undecided(named).length === 0) return { ...withSummary(build), decidedCount: 0 };

  const made = { review, reviewedBy: reviewer.user.login, reviewedAt: deps.clock.now() };
  const committed = await commitDecision(
    deps,
    build,
    undecided,
    await deciding(deps, project, build, made),
  );
  await syncCheckRun(deps, project, committed.build);
  return { ...withSummary(committed.build), decidedCount: committed.decided.length };
}
