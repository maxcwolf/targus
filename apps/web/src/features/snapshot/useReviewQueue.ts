import type { Snapshot } from '@targus/core/browser';
import { useState } from 'react';

import {
  effectiveFilter,
  isReviewable,
  navigationList,
  type SnapshotFilter,
  useStoryQuery,
} from '../build/index.ts';

interface Visit {
  readonly buildId: string;
  readonly filter: SnapshotFilter;
  readonly query: string;
  readonly ids: ReadonlySet<string>;
  /** A decision was made in this build since the page was opened. */
  readonly decided: boolean;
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
  readonly noteDecision: () => void;
}

const isPending = (s: Snapshot): boolean => isReviewable(s) && s.review === 'pending';

export interface ReviewQueueInput {
  readonly buildId: string;
  /** The page's `?filter=`; without one the visit opens on what the build page would show. */
  readonly filter: SnapshotFilter | undefined;
  readonly snapshots: readonly Snapshot[];
  readonly currentId: string;
}

function startVisit(input: ReviewQueueInput, query: string, decided: boolean): Visit {
  const { buildId, filter, snapshots, currentId } = input;
  const active = effectiveFilter(filter, snapshots);
  const ids = new Set(navigationList(snapshots, active, currentId, query).map(({ id }) => id));
  return { buildId, filter: active, query, ids, decided };
}

/**
 * The snapshots of a review, fixed when it starts: those the filter and the search matched then. A decided
 * snapshot so keeps its place, `k` returns to it, and the position counts up to a fixed end. Another
 * build, filter or search starts a new one.
 */
export function useReviewQueue(input: ReviewQueueInput): ReviewQueue {
  const { buildId, filter, snapshots, currentId } = input;
  const query = useStoryQuery();
  const [kept, setKept] = useState(() => startVisit(input, query, false));
  let visit = kept;
  const sameBuild = kept.buildId === buildId;
  const sameFilter = filter === undefined || filter === kept.filter;
  if (!sameBuild || !sameFilter || query !== kept.query) {
    visit = startVisit(input, query, sameBuild && kept.decided);
    setKept(visit);
  }
  const list = snapshots.filter((s) => visit.ids.has(s.id) || s.id === currentId);
  const index = list.findIndex((snapshot) => snapshot.id === currentId);
  const others = [...list.slice(index + 1), ...list.slice(0, index)];
  return {
    filter: visit.filter,
    list,
    index,
    nextPending: others.find(isPending),
    finished: visit.decided && !snapshots.some(isPending),
    noteDecision: () => {
      setKept((current) => ({ ...current, decided: true }));
    },
  };
}
