import type { ReviewDecision, Snapshot } from '@targus/core/browser';
import { type RefObject, useCallback, useEffect, useRef } from 'react';

import {
  type FailedDecision,
  type Skipped,
  useBulkReview,
  useFailedDecisions,
  useSnapshotsInFlight,
} from './decisions.ts';

/**
 * Approves or denies the snapshots; `button` is the one that was pressed. With `onlyPending`, those
 * that somebody else has decided since the page was loaded stay as they are. The same function every
 * time, or each decision would draw every row of the table again.
 */
export type Decide = (
  button: HTMLElement,
  decision: ReviewDecision,
  snapshots: readonly Snapshot[],
  onlyPending: boolean,
) => void;

/** Reviewing from the build's table: what its rows need. */
export interface TableReview {
  readonly decide: Decide;
  /** What the last decision left alone, if anything. */
  readonly skipped: Skipped | null;
  readonly inFlight: ReadonlySet<string>;
  /** The latest decision of a snapshot, if the API rejected it. */
  readonly failureOf: (snapshotId: string) => FailedDecision | undefined;
}

/** The buttons like `pressed` in the other rows, nearest first: the ones below, then above. */
function sameButtonElsewhere(
  table: RefObject<HTMLElement | null>,
  pressed: HTMLElement,
): HTMLElement[] {
  const kind = pressed.dataset.decision ?? '';
  const all = [
    ...(table.current?.querySelectorAll<HTMLElement>(`[data-decision="${kind}"]`) ?? []),
  ];
  const index = all.indexOf(pressed);
  return [...all.slice(index + 1), ...all.slice(0, index).reverse()];
}

/**
 * A decision can take the row it was made on out of the filter, and the pressed button with it. The
 * browser then forgets where the keyboard was, so focus goes to the same button of the nearest row
 * that is left, or to the table when none is.
 */
function useFocusAfterDecision(
  table: RefObject<HTMLElement | null>,
  shown: readonly Snapshot[],
): (pressed: HTMLElement) => void {
  const last = useRef<{ pressed: HTMLElement; others: HTMLElement[] } | null>(null);
  useEffect(() => {
    if (last.current === null || last.current.pressed.isConnected) return;
    const next = last.current.others.find((button) => button.isConnected) ?? table.current;
    last.current = null;
    if (document.activeElement === document.body) next?.focus();
  }, [shown, table]);
  return useCallback(
    (pressed) => {
      last.current = { pressed, others: sameButtonElsewhere(table, pressed) };
    },
    [table],
  );
}

/** `shown` are the snapshots in the table, and `table` the element that holds it. */
export function useTableReview(
  buildId: string,
  shown: readonly Snapshot[],
  table: RefObject<HTMLElement | null>,
): TableReview {
  const { review, skipped } = useBulkReview(buildId);
  const inFlight = useSnapshotsInFlight(buildId);
  const { failures } = useFailedDecisions(buildId, shown);
  const keepFocus = useFocusAfterDecision(table, shown);
  const failed = new Map(failures.flatMap((f) => f.snapshotIds.map((id) => [id, f] as const)));
  const decide = useCallback<Decide>(
    (button, decision, snapshots, onlyPending) => {
      keepFocus(button);
      review({ decision, snapshotIds: snapshots.map(({ id }) => id), onlyPending });
    },
    [keepFocus, review],
  );
  return {
    decide,
    skipped,
    inFlight,
    failureOf: (snapshotId) => failed.get(snapshotId),
  };
}
