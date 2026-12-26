import {
  type Mutation,
  type QueryClient,
  useIsMutating,
  useMutation,
  useMutationState,
  useQueryClient,
} from '@tanstack/react-query';
import type { ReviewDecision } from '@targus/core/browser';

import { reviewSnapshots } from '../../api-client/index.ts';
import { applyBuildUpdate, refetchBuild } from './cache.ts';

/** What one approve or deny of the story on screen sends. */
export interface ReviewVariables {
  readonly snapshotId: string;
  readonly decision: ReviewDecision;
}

/** What one approve or deny from the build's table sends: a story, or several at once. */
export interface BulkReviewVariables {
  readonly snapshotIds: readonly string[];
  readonly decision: ReviewDecision;
}

type AnyReviewVariables = ReviewVariables | BulkReviewVariables;

/** A decision the API rejected, and why. */
export interface FailedDecision extends BulkReviewVariables {
  /** The mutation that failed. */
  readonly id: number;
  readonly error: Error;
}

interface Outcome extends BulkReviewVariables {
  readonly id: number;
  /** Null while the request is in flight and once it has succeeded. */
  readonly error: Error | null;
}

/**
 * The mutation key of every approve and deny in a build. The decisions stay in the mutation
 * cache after the reviewer moves on, so a failure can be listed on any page of the build.
 */
export function reviewMutationKey(buildId: string): readonly ['review', string] {
  return ['review', buildId];
}

function idsOf(variables: AnyReviewVariables): readonly string[] {
  return 'snapshotIds' in variables ? variables.snapshotIds : [variables.snapshotId];
}

function outcomeOf(mutation: Mutation): Outcome | undefined {
  const variables = mutation.state.variables as AnyReviewVariables | undefined;
  return (
    variables && {
      id: mutation.mutationId,
      snapshotIds: idsOf(variables),
      decision: variables.decision,
      error: mutation.state.error,
    }
  );
}

/**
 * The decisions that failed, each with the snapshots it is still the latest decision of. Outcomes
 * come oldest first (the cache's order), so deciding a snapshot again replaces its failure,
 * whatever the new outcome.
 */
function latestFailures(outcomes: readonly (Outcome | undefined)[]): FailedDecision[] {
  const latest = new Map<string, number>();
  for (const outcome of outcomes) {
    for (const snapshotId of outcome?.snapshotIds ?? []) latest.set(snapshotId, outcome?.id ?? 0);
  }
  return outcomes.flatMap((outcome) => {
    if (!outcome?.error) return [];
    const snapshotIds = outcome.snapshotIds.filter((id) => latest.get(id) === outcome.id);
    return snapshotIds.length === 0 ? [] : [{ ...outcome, error: outcome.error, snapshotIds }];
  });
}

/** Drops the settled decisions of a build that `isStale` picks. */
function removeSettled(
  queryClient: QueryClient,
  buildId: string,
  isStale: (outcome: Outcome) => boolean,
): void {
  const cache = queryClient.getMutationCache();
  const settled = cache.findAll({
    mutationKey: reviewMutationKey(buildId),
    predicate: (mutation) => {
      const outcome = outcomeOf(mutation);
      return mutation.state.status !== 'pending' && outcome !== undefined && isStale(outcome);
    },
  });
  for (const mutation of settled) cache.remove(mutation);
}

/**
 * When a decision settles (it is still pending then, so it stays), drop the settled decisions made
 * before it of the same snapshots. Only older ones: a newer decision that has already failed is
 * still the snapshot's latest, and an older success must never hide that failure.
 */
export function forgetSupersededDecisions(
  queryClient: QueryClient,
  buildId: string,
  settling: AnyReviewVariables,
): void {
  const own = queryClient.getMutationCache().find({
    mutationKey: reviewMutationKey(buildId),
    predicate: (mutation) => mutation.state.variables === settling,
  });
  if (!own) return;
  const ids = new Set(idsOf(settling));
  removeSettled(
    queryClient,
    buildId,
    ({ id, snapshotIds }) => id < own.mutationId && snapshotIds.every((other) => ids.has(other)),
  );
}

/** After an approve-all: the failures that were about nothing but the snapshots it decided. */
export function forgetFailuresOf(
  queryClient: QueryClient,
  buildId: string,
  snapshotIds: readonly string[],
): void {
  const decided = new Set(snapshotIds);
  const all = queryClient.getMutationCache().findAll({ mutationKey: reviewMutationKey(buildId) });
  const answered = latestFailures(all.map(outcomeOf))
    .filter((failure) => failure.snapshotIds.every((id) => decided.has(id)))
    .map(({ id }) => id);
  removeSettled(queryClient, buildId, ({ id }) => answered.includes(id));
}

/**
 * Approve or deny snapshots from the build's table. The page shows the result once the build has
 * been read again, and until then the decision counts as in flight. `FailedDecisions` lists it when
 * it fails.
 */
export function useBulkReview(buildId: string): (variables: BulkReviewVariables) => void {
  const queryClient = useQueryClient();
  const { mutate } = useMutation({
    mutationKey: reviewMutationKey(buildId),
    // Never collected: a failure stays listed until it is dismissed or the story decided again.
    gcTime: Infinity,
    mutationFn: ({ decision, snapshotIds }: BulkReviewVariables) =>
      reviewSnapshots(buildId, decision, snapshotIds),
    onSuccess: (response) => applyBuildUpdate(queryClient, response),
    // Some of them may have been decided all the same, here or by someone else. Not awaited, so the
    // failure shows at once.
    onError: () => {
      refetchBuild(queryClient, buildId);
    },
    onSettled: (_data, _error, variables) => {
      forgetSupersededDecisions(queryClient, buildId, variables);
    },
  });
  return mutate;
}

/** The snapshots with a decision in flight, from any page of the build. */
export function useSnapshotsInFlight(buildId: string): ReadonlySet<string> {
  const pending = useMutationState({
    filters: { mutationKey: reviewMutationKey(buildId), status: 'pending' },
    select: outcomeOf,
  });
  return new Set(pending.flatMap((outcome) => outcome?.snapshotIds ?? []));
}

/**
 * Whether a decision on the snapshot is in flight, from any observer: a second decision must
 * wait for the first, or the two could settle in either order.
 */
export function useDecisionInFlight(buildId: string, snapshotId: string): boolean {
  const pending = useIsMutating({
    mutationKey: reviewMutationKey(buildId),
    predicate: (mutation) => outcomeOf(mutation)?.snapshotIds.includes(snapshotId) ?? false,
  });
  return pending > 0;
}

/** The build's failed decisions, oldest first, and a way to dismiss one. */
export function useFailedDecisions(buildId: string): {
  readonly failures: readonly FailedDecision[];
  readonly dismiss: (failure: FailedDecision) => void;
} {
  const queryClient = useQueryClient();
  const outcomes = useMutationState({
    filters: { mutationKey: reviewMutationKey(buildId) },
    select: outcomeOf,
  });
  return {
    failures: latestFailures(outcomes),
    dismiss: ({ id }) => {
      removeSettled(queryClient, buildId, (outcome) => outcome.id === id);
    },
  };
}
