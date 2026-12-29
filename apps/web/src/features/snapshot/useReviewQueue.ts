import type { Snapshot } from '@targus/core/browser';
import { useMemo, useState } from 'react';

import {
  effectiveFilter,
  isReviewable,
  isUnreviewed,
  navigationList,
  type SnapshotFilter,
  useStoryQuery,
} from '../build/index.ts';

interface Visit {
  readonly buildId: string;
  readonly filter: SnapshotFilter;
  readonly query: string;
  readonly ids: ReadonlySet<string>;
  /** The snapshot decided last in this build since the page was opened, if any was. */
  readonly decidedId: string | null;
}

export interface ReviewQueue {
  readonly filter: SnapshotFilter;
  /** The snapshots to step through, in build order. */
  readonly list: readonly Snapshot[];
  readonly index: number;
  /** The next snapshot that waits on a decision, going round to the ones skipped earlier. */
  readonly nextPending: Snapshot | undefined;
  /** A decision was made during this visit and none is left to make. */
  readonly finished: boolean;
  /**
   * What Undo takes back: the decision on the snapshot on screen, or, while that has none, the last
   * one of this visit, since a decision moves on to the next snapshot.
   */
  readonly undoable: Snapshot | undefined;
  readonly noteDecision: (snapshotId: string) => void;
}

const isDecided = (s: Snapshot): boolean => isReviewable(s) && s.review !== 'pending';

export interface ReviewQueueInput {
  readonly buildId: string;
  /**
   * The page's `?filter=`. Without one, as in the link to a comment, the visit is of the changes when
   * it opens on one that waits, else of what the build page would show.
   */
  readonly filter: SnapshotFilter | undefined;
  readonly snapshots: readonly Snapshot[];
  readonly currentId: string;
}

function startVisit(input: ReviewQueueInput, query: string, decidedId: string | null): Visit {
  const { buildId, filter, snapshots, currentId } = input;
  const opensOnChange = snapshots.some((s) => s.id === currentId && isUnreviewed(s));
  const active = filter ?? (opensOnChange ? 'unreviewed' : effectiveFilter(undefined, snapshots));
  const ids = new Set(navigationList(snapshots, active, currentId, query).map(({ id }) => id));
  return { buildId, filter: active, query, ids, decidedId };
}

/**
 * The snapshots of a review, fixed when it starts: those the filter and the search matched then. A decided
 * snapshot so keeps its place, `k` returns to it, and the position counts up to a fixed end. Another
 * build, filter or search starts a new one.
 */
export function useReviewQueue(input: ReviewQueueInput): ReviewQueue {
  const { buildId, filter, snapshots, currentId } = input;
  const query = useStoryQuery();
  const [kept, setKept] = useState(() => startVisit(input, query, null));
  let visit = kept;
  const sameBuild = kept.buildId === buildId;
  const sameFilter = filter === undefined || filter === kept.filter;
  if (!sameBuild || !sameFilter || query !== kept.query) {
    visit = startVisit(input, query, sameBuild ? kept.decidedId : null);
    setKept(visit);
  }
  // The same array while nothing in it changes, so the list beside the capture is not drawn again.
  const list = useMemo(
    () => snapshots.filter((s) => visit.ids.has(s.id) || s.id === currentId),
    [snapshots, visit.ids, currentId],
  );
  const index = list.findIndex((snapshot) => snapshot.id === currentId);
  const { decidedId } = visit;
  const decided = [currentId, decidedId].map((id) => snapshots.find((s) => s.id === id));
  const others = [...list.slice(index + 1), ...list.slice(0, index)];
  return {
    filter: visit.filter,
    list,
    index,
    nextPending: others.find(isUnreviewed),
    finished: decidedId !== null && !snapshots.some(isUnreviewed),
    undoable: decided.find((snapshot) => snapshot !== undefined && isDecided(snapshot)),
    noteDecision: (snapshotId) => {
      setKept((current) => ({ ...current, decidedId: snapshotId }));
    },
  };
}
