import { useNavigate } from '@tanstack/react-router';
import type { BuildWithSummary, Snapshot } from '@targus/core/browser';

import {
  fullStoryName,
  isReviewable,
  isUnreviewed,
  reviewedFilter,
  type SnapshotFilter,
} from '../build/index.ts';
import { hasUnsentComment } from '../comments/index.ts';
import { isTyping, useHotkeys } from '../../components/useHotkeys.ts';
import type { CommentsPanelState } from './useCommentsPanel.ts';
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
  /** Null while comments are off. */
  readonly comments: CommentsPanelState | null;
  /** Says what happened; `unexplainedId` is the snapshot that was denied without a reason. */
  readonly notify: (message: string, unexplainedId?: string) => void;
}

/** Why the snapshot cannot be decided right now, in words for the reviewer; null when it can. */
function whyBlocked(snapshot: Snapshot, images: ImagesState): string | null {
  if (!isReviewable(snapshot)) return 'This story has nothing to review';
  if (images === 'failed') return 'An image did not load: try it again first';
  if (images === 'loading') return 'Waiting for the images to load';
  return null;
}

const verbs = { approve: 'Approved', deny: 'Denied' } as const;

/** The decision keys act once per press: holding one must not decide snapshot after snapshot. */
const decisionKeys: readonly string[] = ['a', 'd', 'u'];

/** Approve or deny: what is decided on the images on screen. */
type Verdict = keyof typeof verbs;

/** j/k and ←/→ move (and repeat while held), a/d decide, u undoes, Esc goes back. */
function useShortcuts(actions: {
  readonly next: () => void;
  readonly previous: () => void;
  readonly decide: (decision: Verdict) => Promise<boolean>;
  readonly undo: () => void;
  readonly back: () => void;
  /** While true the keys do nothing. */
  readonly isWaiting: () => boolean;
}): void {
  const { decide, isWaiting } = actions;
  const unlessWaiting = (action: () => void) => () => {
    if (!isWaiting()) action();
  };
  const next = unlessWaiting(actions.next);
  const previous = unlessWaiting(actions.previous);
  useHotkeys(
    {
      j: next,
      ArrowRight: next,
      k: previous,
      ArrowLeft: previous,
      a: unlessWaiting(() => void decide('approve')),
      d: unlessWaiting(() => void decide('deny')),
      u: unlessWaiting(actions.undo),
      Escape: actions.back,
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
  /** Whether the page may go to another snapshot by itself. */
  readonly mayMove: () => boolean;
}): () => void {
  const { undoable, review, notify, goTo, mayMove } = input;
  return () => {
    if (!undoable || review.isPending) {
      notify(undoable ? 'Still saving the last decision' : 'No decision to undo');
      return;
    }
    // Its images need not have been on screen: this decides nothing about them.
    review.decide(undoable.id, 'undo').then(
      () => {
        notify(`${fullStoryName(undoable)} is unreviewed again`);
        if (mayMove()) goTo(undoable);
      },
      () => undefined, // FailedDecisions lists the failure
    );
  };
}

/**
 * What is said of a decision that was stored. `last`: it was the last one to make. `unsent`: it left the
 * reviewer where they were, since they have not sent the comment they wrote there.
 */
function messageOf(
  snapshot: Snapshot,
  decision: Verdict,
  about: { readonly reason: string | undefined; readonly last: boolean; readonly unsent: boolean },
): string {
  const name = fullStoryName(snapshot);
  const isAddition = about.reason !== undefined && snapshot.review === 'denied';
  return [
    isAddition ? `Added the reason to ${name}` : `${verbs[decision]} ${name}`,
    ...(about.last ? ['All changes reviewed'] : []),
    ...(about.unsent ? ['Your comment is not sent yet'] : []),
  ].join('. ');
}

/**
 * Approves or denies the snapshot. In the Unreviewed filter that moves on to the next one still pending, if
 * any. Resolves to whether the decision was stored. The `reason` is that of a denial.
 */
function useDecide(
  input: SnapshotReviewInput & {
    readonly blocked: string | null;
    readonly review: SnapshotReviewState;
    readonly goTo: (snapshot: Snapshot | undefined) => void;
    readonly mayMove: () => boolean;
  },
): (decision: Verdict, reason?: string) => Promise<boolean> {
  const { snapshots, snapshot, queue, comments, notify, blocked, review, goTo, mayMove } = input;
  const { filter, nextPending } = queue;
  return (decision, reason) => {
    if (blocked !== null || review.isPending) {
      notify(blocked ?? 'Still saving the last decision');
      return Promise.resolve(false);
    }
    const last = !snapshots.some((other) => other.id !== snapshot.id && isUnreviewed(other));
    // A promise rather than callbacks passed to mutate(), which TanStack Query skips once the
    // observer has moved on. The cache is already updated when this resolves: toast, then go.
    return review.decide(snapshot.id, decision, reason).then(
      () => {
        const isMoving = filter === 'unreviewed' && nextPending !== undefined && mayMove();
        const unsent = isMoving && comments !== null && hasUnsentComment(snapshot.id, reason);
        const isUnexplained = decision === 'deny' && reason === undefined && comments !== null;
        notify(
          messageOf(snapshot, decision, { reason, last, unsent }),
          isUnexplained ? snapshot.id : undefined,
        );
        queue.noteDecision(snapshot.id);
        if (isMoving && !unsent) goTo(nextPending);
        return true;
      },
      () => false, // FailedDecisions lists the failure, wherever the reviewer is by then
    );
  };
}

/** The review mutation, prev/next within the queue and the review shortcuts for one snapshot. */
export function useSnapshotReview(input: SnapshotReviewInput) {
  const { item, snapshots, snapshot, queue, images, comments, notify } = input;
  const { list, index, filter } = queue;
  const buildId = item.build.id;
  const { goTo, goBack } = useMoves(buildId, filter, snapshot);
  const review = useReview(buildId, snapshot.id);
  const shown = useShownId(snapshot.id);
  const previous = list[index - 1];
  const next = list[index + 1];
  const blocked = whyBlocked(snapshot, images);
  // The box was asked for and is not there yet: what is typed already is meant for it.
  const isWaiting = (): boolean => comments?.isOpening() === true;
  // Whether the page may go to another snapshot by itself. Not once the reviewer has moved on or left,
  // and never while they write: the letters that were to be text would decide the next story.
  const mayMove = (): boolean => shown.current === snapshot.id && !isTyping() && !isWaiting();
  const undo = useUndo({ undoable: queue.undoable, review, notify, goTo, mayMove });
  const decide = useDecide({ ...input, blocked, review, goTo, mayMove });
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
      if (comments?.open) comments.close();
      else goBack(backFilter);
    },
    isWaiting,
  });
  return { review, previous, next, blocked, decide, undo, backFilter };
}

export type SnapshotReview = ReturnType<typeof useSnapshotReview>;
