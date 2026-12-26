import { useNavigate } from '@tanstack/react-router';
import type { BuildWithSummary, Snapshot } from '@targus/core/browser';

import {
  fullStoryName,
  isReviewable,
  reviewedFilter,
  type SnapshotFilter,
} from '../build/index.ts';
import { useHotkeys } from '../../components/useHotkeys.ts';
import { type SnapshotReviewState, useReview } from './useReview.ts';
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

const verbs = { approve: 'Approved', deny: 'Denied' } as const;

/** The decision keys act once per press: holding one must not decide snapshot after snapshot. */
const decisionKeys: readonly string[] = ['a', 'd', 'u'];

/** Approve or deny: what is decided on the images on screen. */
type Verdict = keyof typeof verbs;

/** j/k and ←/→ move (and repeat while held), a/d decide, u undoes, Esc goes back to the build. */
function useShortcuts(actions: {
  readonly next: () => void;
  readonly previous: () => void;
  readonly decide: (decision: Verdict) => void;
  readonly undo: () => void;
  readonly back: () => void;
}): void {
  const { next, previous, decide, undo, back } = actions;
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
      u: undo,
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

/** Takes back the decision `undoable` has, and goes back to it when it is another snapshot. */
function useUndo(input: {
  readonly undoable: Snapshot | undefined;
  readonly review: SnapshotReviewState;
  readonly notify: (message: string) => void;
  readonly goTo: (snapshot: Snapshot) => void;
  /** Whether the reviewer is still on the snapshot Undo was pressed on. */
  readonly isHere: () => boolean;
}): () => void {
  const { undoable, review, notify, goTo, isHere } = input;
  return () => {
    if (!undoable || review.isPending) {
      notify(undoable ? 'Still saving the last decision' : 'No decision to undo');
      return;
    }
    // Its images need not have been on screen: this decides nothing about them.
    review.decide(undoable.id, 'undo').then(
      () => {
        notify(`${fullStoryName(undoable)} is unreviewed again`);
        if (isHere()) goTo(undoable);
      },
      () => undefined, // FailedDecisions lists the failure
    );
  };
}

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
  const isHere = (): boolean => shown.current === snapshot.id;
  const undo = useUndo({ undoable: queue.undoable, review, notify, goTo, isHere });

  const decide = (decision: Verdict): void => {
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
    review.decide(snapshot.id, decision).then(
      () => {
        notify(
          `${verbs[decision]} ${fullStoryName(snapshot)}${last ? '. All changes reviewed' : ''}`,
        );
        queue.noteDecision(snapshot.id);
        if (isHere() && filter === 'unreviewed') goTo(nextPending);
      },
      () => undefined, // FailedDecisions lists the failure, wherever the reviewer is by then
    );
  };
  // Nothing is unreviewed once finished: show what was decided instead of an empty list.
  const backFilter = queue.finished && filter === 'unreviewed' ? reviewedFilter(snapshots) : filter;
  useShortcuts({
    next: () => {
      goTo(next);
    },
    previous: () => {
      goTo(previous);
    },
    decide,
    undo,
    back: () => {
      goBack(backFilter);
    },
  });
  return { review, previous, next, blocked, decide, undo, backFilter };
}

export type SnapshotReview = ReturnType<typeof useSnapshotReview>;
