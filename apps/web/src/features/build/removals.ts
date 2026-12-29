import { isReviewable, type Snapshot } from '@targus/core/browser';

import { plural } from '../../components/format.ts';

/** The removed snapshots a reviewer has to confirm, as the build lost most of what it had. */
export function unconfirmedRemovals(snapshots: readonly Snapshot[]): readonly Snapshot[] {
  return snapshots.filter(
    (s) => s.state === 'removed' && isReviewable(s) && s.review === 'pending',
  );
}

/** "2 changes", "149 removed snapshots", or "1 change and 149 removed snapshots". */
export function changesAndRemovals(total: number, removals: number): string {
  const removed = plural(removals, 'removed snapshot');
  if (removals === 0) return plural(total, 'change');
  return total === removals ? removed : `${plural(total - removals, 'change')} and ${removed}`;
}

/** What approving them all does: "approve 1 change and remove 149 snapshots from the baseline". */
export function approvalOf(pending: readonly Snapshot[]): string {
  const removals = unconfirmedRemovals(pending).length;
  const changes = pending.length - removals;
  const parts = [
    changes > 0 || removals === 0 ? `approve ${plural(changes, 'change')}` : '',
    removals > 0 ? `remove ${plural(removals, 'snapshot')} from the baseline` : '',
  ];
  return parts.filter((part) => part !== '').join(' and ');
}
