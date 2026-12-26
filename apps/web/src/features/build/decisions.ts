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

/** What one decision on a story from its own page sends. */
export interface ReviewVariables {
  readonly snapshotId: string;
  readonly decision: ReviewDecision;
}

/** What one decision from the build's table sends: about a story, or several at once. */
interface DecidedSnapshots {
  readonly snapshotIds: readonly string[];
  readonly decision: ReviewDecision;
}

export interface BulkReviewVariables extends DecidedSnapshots {
  /** Leave the ones another review has decided meanwhile as they are. */
  readonly onlyPending: boolean;
}

/** What each decision is called on its button, and when it failed. */
export const decisionNames: Record<ReviewDecision, string> = {
  approve: 'Approve',
  deny: 'Deny',
  undo: 'Undo',
};

type AnyReviewVariables = ReviewVariables | BulkReviewVariables;

/** A decision the API rejected, and why. */
export interface FailedDecision extends DecidedSnapshots {
  /** The mutation that failed. */
  readonly id: number;
  readonly error: Error;
}

interface Outcome extends DecidedSnapshots {
  readonly id: number;
  /** Null while the request is in flight and once it has succeeded. */
  readonly error: Error | null;
}

/**
 * The mutation key of every decision in a build. The decisions stay in the mutation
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

/** The changes a review of several left alone, since another one had decided them first. */
export interface Skipped {
  readonly decision: ReviewDecision;
  readonly count: number;
}

/**
 * Approve or deny snapshots from the build's table. The page shows the result once the build has
 * been read again, and until then the decision counts as in flight. `FailedDecisions` lists it when
 * it fails, and `skipped` is what the last one left alone.
 */
export function useBulkReview(buildId: string): {
  readonly review: (variables: BulkReviewVariables) => void;
  readonly skipped: Skipped | null;
} {
  const queryClient = useQueryClient();
  const { mutate, data, variables } = useMutation({
    mutationKey: reviewMutationKey(buildId),
    // Never collected: a failure stays listed until it is dismissed or the story decided again.
    gcTime: Infinity,
    mutationFn: ({ decision, snapshotIds, onlyPending }: BulkReviewVariables) =>
      reviewSnapshots(buildId, decision, snapshotIds, onlyPending),
    onSuccess: (response) => applyBuildUpdate(queryClient, response),
    // Some of them may have been decided all the same, here or by someone else. Not awaited, so the
    // failure shows at once.
    onError: () => {
      refetchBuild(queryClient, buildId);
    },
    onSettled: (_data, _error, settled) => {
      forgetSupersededDecisions(queryClient, buildId, settled);
    },
  });
  const count = data?.skippedCount ?? 0;
  return {
    review: mutate,
    skipped: count > 0 && variables ? { decision: variables.decision, count } : null,
  };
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
