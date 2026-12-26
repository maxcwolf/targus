import {
  buildStatusFromTally,
  removedImageHash,
  tallySnapshots,
  TargusError,
  type BuildStatusSummary,
  type ReviewState,
  type SnapshotTally,
} from '@targus/core';

import type { ApprovalIdentity } from '../ports/approval-repository.ts';
import type { ApprovalChanges, BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import type { ServiceDeps } from './deps.ts';
import { isIn, quarantineOf } from './quarantine.ts';

/** The approval pair of a reviewable snapshot (plan.md section 6, rule 3). */
export function pairOf(projectId: string, snapshot: SnapshotRecord): ApprovalIdentity {
  const toHash = snapshot.state === 'removed' ? removedImageHash : snapshot.imageHash;
  if (toHash === null)
    throw new TargusError('conflict', 'a snapshot without an image has no review');
  const { storyId, variant, baselineHash: fromHash } = snapshot;
  return { projectId, storyId, variant, fromHash, toHash };
}

/**
 * When the check of a build changed now is due: now, or never when there is no GitHub App that could
 * be told (ADR 0059).
 */
export function checkDueNow(deps: Pick<ServiceDeps, 'clock'>, project: Project): Date | null {
  return project.org.installationId === null ? null : deps.clock.now();
}

/** The tally with the unchanged stories retention deleted from the build, which it still counts. */
function withDeletedStories({ prunedAt, tally: stored }: BuildRecord, tally: SnapshotTally) {
  if (prunedAt === null) return tally;
  const { unchanged, skipped } = stored.counts;
  return { ...tally, counts: { ...tally.counts, unchanged, skipped } };
}

/** How often a decision is re-read and retried when another review of the build commits first. */
const commitAttempts = 5;

export interface Decision {
  readonly review: ReviewState;
  /** Both null for an approval carried over from another build, and for a decision taken back. */
  readonly reviewedBy: string | null;
  readonly reviewedAt: Date | null;
  /** The approvals the decision changes, given the snapshots it applies to as they were before. */
  readonly approvals: (decided: readonly SnapshotRecord[]) => ApprovalChanges;
}

/** Which snapshots of a build a decision applies to, knowing which of them are quarantined. */
type PickSnapshots = (
  snapshots: readonly SnapshotRecord[],
  isQuarantined: (snapshot: SnapshotRecord) => boolean,
) => SnapshotRecord[];

/** What a committed decision changed. */
export interface Committed {
  readonly build: BuildRecord;
  /** The build's status right before it. */
  readonly before: BuildStatusSummary['status'];
  /** The build's review version since it. */
  readonly version: number;
  readonly summary: BuildStatusSummary;
  /** The snapshots the decision applied to, as they now are. */
  readonly decided: SnapshotRecord[];
  /** Every snapshot of the build, as it now is. */
  readonly snapshots: SnapshotRecord[];
  readonly approvals: ApprovalChanges;
}

/**
 * Apply `decision` to the snapshots `pick` chooses, with the approvals it changes, and fold the
 * build's tally and status from all of them, committing only if no other review changed the
 * build since they were read (ADR 0013, ADR 0026). Otherwise read again and redo it, so two
 * reviewers acting at once cannot leave a tally computed before the other's change, and a
 * snapshot another review decided meanwhile is decided again only if `pick` still chooses it.
 */
export async function commitDecision(
  deps: Pick<ServiceDeps, 'builds' | 'clock' | 'quarantine'>,
  project: Project,
  build: BuildRecord,
  pick: PickSnapshots,
  decision: Decision,
): Promise<Committed> {
  const { review, reviewedBy, reviewedAt } = decision;
  const reviewed = { review, reviewedBy, reviewedAt: reviewedAt?.toISOString() ?? null };
  for (let attempt = 0; attempt < commitAttempts; attempt += 1) {
    const { version, snapshots } = await deps.builds.readForReview(build.id);
    // Read after the version. Whoever quarantines or releases a story meanwhile counts the build again
    // themselves, at a later version, so the last tally stored always knows of it.
    const quarantined = await quarantineOf(deps, build);
    const picked = pick(snapshots, isIn(quarantined));
    const ids = new Set(picked.map((snapshot) => snapshot.id));
    const after = snapshots.map((s) => (ids.has(s.id) ? { ...s, ...reviewed } : s));
    const tally = withDeletedStories(build, tallySnapshots(after, isIn(quarantined)));
    const summary = buildStatusFromTally(tally);
    const { status } = summary;
    const approvals = decision.approvals(picked);
    const checkDueAt = checkDueNow(deps, project);
    const commit = {
      review,
      reviewedBy,
      reviewedAt,
      snapshotIds: [...ids],
      status,
      tally,
      approvals,
      checkDueAt,
    };
    if (await deps.builds.commitReview(build.id, version, commit)) {
      const decided = after.filter((snapshot) => ids.has(snapshot.id));
      const stored = { ...build, status, tally, checkDueAt: checkDueAt?.toISOString() ?? null };
      const tallyBefore = withDeletedStories(build, tallySnapshots(snapshots, isIn(quarantined)));
      const before = buildStatusFromTally(tallyBefore).status;
      return {
        build: stored,
        before,
        version: version + 1,
        summary,
        decided,
        snapshots: after,
        approvals,
      };
    }
  }
  throw new TargusError('conflict', `build ${build.id} is being reviewed concurrently; retry`);
}
