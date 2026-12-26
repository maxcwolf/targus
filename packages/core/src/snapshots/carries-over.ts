import type { Snapshot } from '../contracts/snapshot.ts';

/**
 * Whether a later build with the same code may leave the story out and keep its accepted image
 * (ADR 0064): only when that image is known to be what the code of this build draws. So the story
 * matched its baseline, its change was approved, or it was itself left out for the same reason. A
 * story that errored, was unstable, or waits for a review or was denied is captured again, though
 * the build it is in may well be a baseline (ADR 0056), and so is one that `--filter` left out, also
 * when it is shown as an earlier build captured it.
 */
export function carriesOver(snapshot: Pick<Snapshot, 'state' | 'review' | 'skipReason'>): boolean {
  const { state, review, skipReason } = snapshot;
  if (skipReason === 'filter') return false;
  if (state === 'changed' || state === 'new') return review === 'approved';
  return state === 'unchanged' || (state === 'skipped' && skipReason === 'unaffected');
}
