import type { QueryClient } from '@tanstack/react-query';
import type {
  BuildWithSummary,
  GetBuildResponse,
  ListSnapshotsResponse,
  MeResponse,
  ReviewDecision,
  Snapshot,
} from '@targus/core/browser';

import { queryKeys } from '../../api-client/index.ts';

/** The review each decision gives a snapshot. */
export const reviewAfter: Record<ReviewDecision, Snapshot['review']> = {
  approve: 'approved',
  deny: 'denied',
  undo: 'pending',
};

/** Changes the build's snapshots as they are cached, if they are, so that the page shows it now. */
export function updateSnapshots(
  queryClient: QueryClient,
  buildId: string,
  update: (snapshot: Snapshot) => Snapshot,
): void {
  queryClient.setQueryData<ListSnapshotsResponse>(queryKeys.snapshots(buildId), (list) =>
    list ? { snapshots: list.snapshots.map(update) } : list,
  );
}

/** Shows a decision the API has stored, without waiting for the snapshots to be read again. */
export function showDecision(
  queryClient: QueryClient,
  buildId: string,
  snapshotIds: readonly string[],
  decision: ReviewDecision,
): void {
  const ids = new Set(snapshotIds);
  const me = queryClient.getQueryData<MeResponse>(queryKeys.me);
  const reviewedBy = decision === 'undo' ? null : (me?.user.login ?? null);
  const decided = { review: reviewAfter[decision], reviewedBy };
  updateSnapshots(queryClient, buildId, (snapshot) =>
    ids.has(snapshot.id) ? { ...snapshot, ...decided } : snapshot,
  );
}

/**
 * After a review decision: store the build the API answered with (synchronously, so the page
 * shows it at once), and start refetching the build, its snapshots and the project's builds, with
 * the story histories under their key. The build too, because answers can arrive in another order
 * than the decisions were stored in. A decision also reaches later builds that show the same change
 * (ADR 0059), so the other opened builds are read again when they are next shown. The returned
 * promise settles when the refetches do.
 */
export function applyBuildUpdate(
  queryClient: QueryClient,
  update: BuildWithSummary,
): Promise<void> {
  const { build } = update;
  queryClient.setQueryData<GetBuildResponse>(queryKeys.build(build.id), (cached) => ({
    ...cached,
    build,
    summary: update.summary,
    counts: update.counts,
  }));
  void queryClient.invalidateQueries({ queryKey: queryKeys.openedBuilds, refetchType: 'none' });
  return Promise.all([
    // The key of the build is the start of its snapshots' key too.
    queryClient.invalidateQueries({ queryKey: queryKeys.build(build.id) }),
    queryClient.invalidateQueries({ queryKey: queryKeys.builds(build.projectId) }),
  ]).then(() => undefined);
}

/** After a decision that failed: start reading the build and its snapshots again, as they now are. */
export function refetchBuild(queryClient: QueryClient, buildId: string): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.build(buildId) });
}
