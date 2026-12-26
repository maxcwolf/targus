import { useNavigate } from '@tanstack/react-router';
import type { BuildWithSummary, ReviewDecision, Snapshot } from '@targus/core/browser';

import { fullStoryName, isReviewable, type SnapshotFilter } from '../build/index.ts';
import { useHotkeys } from './useHotkeys.ts';
import { useReview } from './useReview.ts';
import type { ReviewQueue } from './useReviewQueue.ts';
import { useShownId } from './useShownId.ts';
import type { ImagesState } from './useViewer.ts';

export interface SnapshotReviewInput {
  readonly item: BuildWithSummary;
  readonly snapshots: readonly Snapshot[];
  readonly snapshot: Snapshot;
  readonly queue: ReviewQueue;
  /** Whether the images of `snapshot` have been on screen: no decision on unseen pixels. */
  readonly images: ImagesState;
  readonly notify: (message: string) => void;
}

/** Why the snapshot cannot be decided right now, in words for the reviewer; null when it can. */
function whyBlocked(snapshot: Snapshot, images: ImagesState): string | null {
  if (!isReviewable(snapshot)) return 'This story has nothing to review';
  if (images === 'failed') return 'An image did not load: retry it first';
  if (images === 'loading') return 'Waiting for the images to load';
  return null;
}

/** The decision keys act once per press: holding one must not decide snapshot after snapshot. */
const decisionKeys: readonly string[] = ['a', 'd'];

/** j/k and ←/→ move (and repeat while held), a/d decide, Esc goes back to the build. */
function useShortcuts(actions: {
  readonly next: () => void;
  readonly previous: () => void;
  readonly decide: (decision: ReviewDecision) => void;
  readonly back: () => void;
}): void {
  const { next, previous, decide, back } = actions;
  useHotkeys(
    {
      j: next,
      ArrowRight: next,
      k: previous,
      ArrowLeft: previous,
      a: () => {
        decide('approve');
      },
      d: () => {
        decide('deny');
      },
      Escape: back,
    },
    decisionKeys,
  );
}

/** To another snapshot of the review, and back to the build, which marks the one on screen. */
function useMoves(buildId: string, filter: SnapshotFilter, snapshot: Snapshot) {
  const navigate = useNavigate();
  return {
    goTo: (target: Snapshot | undefined): void => {
      if (!target) return;
      void navigate({
        to: '/builds/$buildId/snapshots/$snapshotId',
        params: { buildId, snapshotId: target.id },
        search: { filter },
      });
    },
    goBack: (backFilter: SnapshotFilter): void => {
      void navigate({
        to: '/builds/$buildId',
        params: { buildId },
        search: { filter: backFilter },
        hash: snapshot.id,
      });
    },
  };
}

const verbs: Record<ReviewDecision, string> = { approve: 'Approved', deny: 'Denied' };

/**
 * The review mutation, prev/next within the queue and the review shortcuts for one snapshot.
 * In the Unreviewed filter a decision moves on to the next snapshot still pending, if any.
 */
export function useSnapshotReview(input: SnapshotReviewInput) {
  const { item, snapshots, snapshot, queue, images, notify } = input;
  const { list, index, filter, nextPending } = queue;
  const buildId = item.build.id;
  const { goTo, goBack } = useMoves(buildId, filter, snapshot);
  const review = useReview(buildId, snapshot.id);
  const shown = useShownId(snapshot.id);
  const previous = list[index - 1];
  const next = list[index + 1];
  const blocked = whyBlocked(snapshot, images);

  const decide = (decision: ReviewDecision): void => {
    if (blocked !== null || review.isPending) {
      notify(blocked ?? 'Still saving the last decision');
      return;
    }
    const last = !snapshots.some(
      (other) => other.id !== snapshot.id && isReviewable(other) && other.review === 'pending',
    );
    // A promise rather than callbacks passed to mutate(), which TanStack Query skips once the
    // observer has moved on. The cache is already updated when this resolves: toast, then go,
    // unless the reviewer has meanwhile moved to another snapshot or left the page.
    review.decide(decision).then(
      () => {
        notify(
          `${verbs[decision]} ${fullStoryName(snapshot)}${last ? '. All changes reviewed' : ''}`,
        );
        queue.noteDecision();
        if (shown.current === snapshot.id && filter === 'unreviewed') goTo(nextPending);
      },
      () => undefined, // FailedDecisions lists the failure, wherever the reviewer is by then
    );
  };
  // Nothing is unreviewed once finished: show what was decided instead of an empty list.
  const backFilter = queue.finished && filter === 'unreviewed' ? 'changes' : filter;
  useShortcuts({
    next: () => {
      goTo(next);
    },
    previous: () => {
      goTo(previous);
    },
    decide,
    back: () => {
      goBack(backFilter);
    },
  });
  return { review, previous, next, blocked, decide, backFilter };
}

export type SnapshotReview = ReturnType<typeof useSnapshotReview>;
