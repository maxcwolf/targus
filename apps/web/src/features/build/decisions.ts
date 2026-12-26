import {
  type Mutation,
  type QueryClient,
  useIsMutating,
  useMutation,
  useMutationState,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  BuildWithSummary,
  ReviewDecision,
  ReviewSnapshotsResponse,
  Snapshot,
} from '@targus/core/browser';

import { reviewSnapshots } from '../../api-client/index.ts';
import { useDrafts } from '../../components/drafts.ts';
import { hasUnsentComment } from '../comments/index.ts';
import { applyBuildUpdate, refetchBuild, reviewAfter, showDecision } from './cache.ts';

/** What one decision on a story from its own page sends. */
export interface ReviewVariables {
  readonly snapshotId: string;
  readonly decision: ReviewDecision;
  /** Why it is denied. */
  readonly reason?: string | undefined;
}

/** What one decision from the build's table sends: about a story, or several at once. */
interface DecidedSnapshots {
  readonly snapshotIds: readonly string[];
  readonly decision: ReviewDecision;
  /** Why they are denied. */
  readonly reason?: string | undefined;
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
      reason: variables.reason,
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
 * A review of the build's snapshots, from its table or from a snapshot's page. `send` asks the API and
 * `show` puts its answer on the page; everything that shows the review is then read again, which is
 * not waited for. An answer that does not say which snapshots it decided makes `show` return false:
 * the decision then counts as in flight until the build has been read. `FailedDecisions` lists it
 * when it fails.
 */
export function useReviewMutation<
  Variables extends AnyReviewVariables,
  Response extends BuildWithSummary,
>(
  buildId: string,
  review: {
    readonly send: (variables: Variables) => Promise<Response>;
    readonly show: (response: Response, variables: Variables) => boolean;
  },
) {
  const queryClient = useQueryClient();
  return useMutation<Response, Error, Variables>({
    mutationKey: reviewMutationKey(buildId),
    // Never collected: a failure stays listed until it is dismissed or the story decided again.
    gcTime: Infinity,
    mutationFn: review.send,
    onSuccess: (response, variables) => {
      const isShown = review.show(response, variables);
      const refetched = applyBuildUpdate(queryClient, response, variables.reason !== undefined);
      return isShown ? undefined : refetched;
    },
    // The answer may be all that was lost, or somebody else may have decided.
    onError: (_error, { reason }) => {
      void refetchBuild(queryClient, buildId, reason !== undefined);
    },
    // This decision supersedes the snapshots' earlier ones, so the cache keeps one of each.
    onSettled: (_data, _error, variables) => {
      forgetSupersededDecisions(queryClient, buildId, variables);
    },
  });
}

/** Approve or deny snapshots from the build's table; `skipped` is what the last one left alone. */
export function useBulkReview(buildId: string): {
  readonly review: (variables: BulkReviewVariables) => void;
  readonly skipped: Skipped | null;
} {
  const queryClient = useQueryClient();
  const { mutate, data, variables } = useReviewMutation<
    BulkReviewVariables,
    ReviewSnapshotsResponse
  >(buildId, {
    send: ({ decision, snapshotIds, onlyPending }) =>
      reviewSnapshots(buildId, decision, snapshotIds, onlyPending),
    show: ({ skippedCount }, { decision, snapshotIds }) => {
      if (skippedCount > 0) return false;
      showDecision(queryClient, buildId, snapshotIds, decision);
      return true;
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

/**
 * The build's failed decisions, oldest first, and a way to dismiss one. `snapshots` are those of the
 * build that are on the page: one that has the review that was asked for was decided after all, and
 * only the answer was lost. If it had a reason, that is what failed (`unexplained`), until the reviewer
 * has sent the text in another way or cleared it.
 */
export function useFailedDecisions(
  buildId: string,
  snapshots: readonly Snapshot[],
): {
  readonly failures: readonly FailedDecision[];
  readonly unexplained: readonly FailedDecision[];
  readonly dismiss: (failure: FailedDecision) => void;
} {
  const queryClient = useQueryClient();
  const outcomes = useMutationState({
    filters: { mutationKey: reviewMutationKey(buildId) },
    select: outcomeOf,
  });
  const reviews = new Map(snapshots.map(({ id, review }) => [id, review]));
  const isDecided = ({ snapshotIds, decision }: FailedDecision): boolean =>
    snapshotIds.every((id) => reviews.get(id) === reviewAfter[decision]);
  useDrafts();
  const failed = latestFailures(outcomes);
  return {
    failures: failed.filter((failure) => !isDecided(failure)),
    unexplained: failed.filter(
      (failure) =>
        failure.reason !== undefined &&
        isDecided(failure) &&
        failure.snapshotIds.some((id) => hasUnsentComment(id)),
    ),
    dismiss: ({ id }) => {
      removeSettled(queryClient, buildId, (outcome) => outcome.id === id);
    },
  };
}
