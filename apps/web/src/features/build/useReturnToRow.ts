import { useRouterState } from '@tanstack/react-router';
import type { Snapshot } from '@targus/core/browser';
import { useLayoutEffect, useState } from 'react';

/** The shown snapshot nearest to `id` in the build's order: itself, else the next, else the last. */
function nearestShown(
  id: string,
  snapshots: readonly Snapshot[],
  shown: readonly Snapshot[],
): string | undefined {
  const index = snapshots.findIndex((snapshot) => snapshot.id === id);
  if (index === -1) return undefined;
  const ids = new Set(shown.map((snapshot) => snapshot.id));
  const below = snapshots.slice(index).find((snapshot) => ids.has(snapshot.id));
  const above = snapshots.slice(0, index).findLast((snapshot) => ids.has(snapshot.id));
  return (below ?? above)?.id;
}

/**
 * Coming back from a snapshot, the address ends in `#<its id>`. The table then opens at its row with
 * focus on it, or at the nearest one when the story has just been decided out of the filter. Returns
 * the id of that row, for the table to render it wherever it is.
 */
export function useReturnToRow(
  snapshots: readonly Snapshot[],
  shown: readonly Snapshot[],
): string | undefined {
  const hash = useRouterState({ select: (state) => state.location.hash });
  // Only on arrival: later changes of the list must not move the page.
  const [target] = useState(() => nearestShown(hash, snapshots, shown));
  useLayoutEffect(() => {
    const row = target === undefined ? null : document.getElementById(target);
    if (row === null) return;
    row.scrollIntoView({ block: 'center' });
    row.querySelector<HTMLElement>('.story-link')?.focus({ preventScroll: true });
  }, [target]);
  return target;
}
