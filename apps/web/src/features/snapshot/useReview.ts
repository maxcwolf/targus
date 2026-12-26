import { useQueryClient } from '@tanstack/react-query';
import type { ReviewDecision, ReviewSnapshotResponse } from '@targus/core/browser';

import { reviewSnapshot } from '../../api-client/index.ts';
import {
  type ReviewVariables,
  updateSnapshots,
  useDecisionInFlight,
  useReviewMutation,
} from '../build/index.ts';

/** Reviewing from a snapshot's page. */
export interface SnapshotReviewState {
  /** Whether a decision on the snapshot on screen is in flight. */
  readonly isPending: boolean;
  /** Decides a snapshot of the build: the one on screen, or an earlier one when that is undone. */
  readonly decide: (
    snapshotId: string,
    decision: ReviewDecision,
  ) => Promise<ReviewSnapshotResponse>;
}

/**
 * Approve, deny or undo one snapshot at a time, then fold the API's answer into the cached build and list. The
 * cache is written before the mutation resolves; the follow-up refetch is not awaited, so a
 * caller that navigates on success does so straight after the cache update.
 *
 * The snapshot page keeps one instance as the reviewer moves between snapshots, and its observer
 * follows only the latest request, so `isPending` asks the mutation cache instead: it is true
 * while any decision on `shownId` is in flight, whichever snapshot was decided since. Failures
 * are not reported here: every decision stays in the mutation cache under the build's key, and
 * `FailedDecisions` lists the failed ones wherever the reviewer is in the build.
 */
export function useReview(buildId: string, shownId: string): SnapshotReviewState {
  const queryClient = useQueryClient();
  const mutation = useReviewMutation<ReviewVariables, ReviewSnapshotResponse>(buildId, {
    send: (variables) => reviewSnapshot(variables.snapshotId, variables.decision),
    show: ({ snapshot }) => {
      updateSnapshots(queryClient, buildId, (other) =>
        // A decision says nothing of the story's quarantine, which stays as it was.
        other.id === snapshot.id ? { ...snapshot, quarantine: other.quarantine } : other,
      );
      return true;
    },
  });
  const isPending = useDecisionInFlight(buildId, shownId);
  return {
    isPending,
    decide: (snapshotId, decision) => mutation.mutateAsync({ snapshotId, decision }),
  };
}
