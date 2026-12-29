import type {
  ApiBuildRepository,
  BuildRecord,
  SnapshotRecord,
} from '../../src/ports/build-repository.ts';
import { compareText } from './d1-semantics.ts';
import type { InMemoryApprovals } from './in-memory-approvals.ts';

// The snapshot-review half of the in-memory builds double (in-memory-builds.ts).

/** A build's snapshots as D1 lists them: by story, then variant. */
export const storyOrder = (records: readonly SnapshotRecord[]): SnapshotRecord[] =>
  [...records].sort(
    (a, b) => compareText(a.storyId, b.storyId) || compareText(a.variant, b.variant),
  );

export type Patch = (buildId: string, fields: Partial<BuildRecord>) => void;

/** The state the snapshot-review half shares with the rest of the builds double. */
interface ReviewState {
  readonly builds: readonly BuildRecord[];
  readonly snapshots: Map<string, SnapshotRecord[]>;
  readonly versions: Map<string, number>;
  readonly patch: Patch;
  readonly approvals: InMemoryApprovals;
}

function committer(state: ReviewState): ApiBuildRepository['commitReview'] {
  const { builds, snapshots, versions, patch, approvals } = state;
  return (buildId, readVersion, commit) => {
    const version = versions.get(buildId) ?? 0;
    // No build row, no update: D1's guarded UPDATE matches nothing.
    const exists = builds.some((b) => b.id === buildId);
    if (!exists || version !== readVersion) return Promise.resolve(false);
    const { snapshotIds, review, reviewedBy, reviewedAt, status, tally } = commit;
    const checkDueAt = commit.checkDueAt?.toISOString() ?? null;
    const ids = new Set(snapshotIds);
    const decided = { review, reviewedBy, reviewedAt: reviewedAt?.toISOString() ?? null };
    snapshots.set(
      buildId,
      (snapshots.get(buildId) ?? []).map((s) => (ids.has(s.id) ? { ...s, ...decided } : s)),
    );
    commit.approvals.withdraw.forEach((pair) => {
      approvals.withdraw(pair);
    });
    commit.approvals.record.forEach(({ id, approval }) => {
      approvals.record(id, approval);
    });
    patch(buildId, { status, tally, checkDueAt });
    versions.set(buildId, version + 1);
    return Promise.resolve(true);
  };
}

/** The snapshot-review half of the builds double; a review's approvals go to `approvals`. */
export function snapshotReviews(
  state: ReviewState,
): Pick<
  ApiBuildRepository,
  'findSnapshotById' | 'readForReview' | 'commitReview' | 'listLaterSnapshots'
> {
  const { builds, snapshots, versions } = state;
  return {
    listLaterSnapshots: (projectId, after, storyIds, review, limit) =>
      Promise.resolve(
        builds
          .filter((b) => b.projectId === projectId && b.number > after)
          .filter((b) => b.status !== 'in_progress')
          .sort((a, b) => b.number - a.number)
          .flatMap((build) =>
            storyOrder(snapshots.get(build.id) ?? []).map((snapshot) => ({ build, snapshot })),
          )
          .filter(({ snapshot: s }) => storyIds.includes(s.storyId) && s.review === review)
          .filter(({ snapshot: s }) => s.state !== 'unchanged' && s.state !== 'skipped')
          .slice(0, limit),
      ),
    findSnapshotById: (snapshotId) =>
      Promise.resolve(
        [...snapshots.values()].flat().find((snapshot) => snapshot.id === snapshotId) ?? null,
      ),
    readForReview: (buildId) =>
      Promise.resolve({
        version: versions.get(buildId) ?? 0,
        snapshots: storyOrder(snapshots.get(buildId) ?? []),
      }),
    commitReview: committer(state),
  };
}
