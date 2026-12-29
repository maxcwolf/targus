import { type BuildWithSummary, isReviewable, type Snapshot } from '@targus/core/browser';

import { plural } from '../../components/format.ts';
import { changesAndRemovals } from './removals.ts';

/** The one-line status under the build header. */
export interface SummaryLine {
  /** What keeps the check red, each with the filter that shows it: "1 change denied". */
  readonly links: readonly { readonly filter: 'error' | 'denied'; readonly text: string }[];
  /** The rest of the line; empty when the links are all there is to say. */
  readonly text: string;
}

/** How many snapshots that a reviewer had to confirm as removed have this review. */
const removals = (snapshots: readonly Snapshot[], review: Snapshot['review']): number =>
  snapshots.filter((s) => s.state === 'removed' && isReviewable(s) && s.review === review).length;

function decisions(
  { summary, counts }: BuildWithSummary,
  snapshots: readonly Snapshot[],
): string[] {
  const { status, pendingCount } = summary;
  if (status === 'accepted') return ['All changes approved'];
  if (status === 'passed') {
    return [counts.quarantined > 0 ? 'Nothing to review' : 'No visual changes'];
  }
  if (pendingCount === 0) return [];
  return [`${changesAndRemovals(pendingCount, removals(snapshots, 'pending'))} awaiting review`];
}

function finished(item: BuildWithSummary, snapshots: readonly Snapshot[]): string {
  const { build, counts } = item;
  const outcome = build.firstBuild
    ? [
        `First build: ${plural(counts.new, 'snapshot')} ${counts.new === 1 ? 'is' : 'are'} now the baseline`,
      ]
    : decisions(item, snapshots);
  const saysRemoved =
    removals(snapshots, 'denied') > 0 || outcome.some((part) => part.includes('removed'));
  return [
    ...outcome,
    counts.removed > 0 && !saysRemoved ? `${String(counts.removed)} removed` : '',
    counts.skipped > 0 ? `${String(counts.skipped)} skipped` : '',
    counts.quarantined > 0 ? plural(counts.quarantined, 'quarantined snapshot') : '',
  ]
    .filter((part) => part !== '')
    .join(', ');
}

/** `snapshots` are the build's, to tell the changes that wait from the removals that do. */
export function summaryLine(item: BuildWithSummary, snapshots: readonly Snapshot[]): SummaryLine {
  const { build, summary } = item;
  if (build.abandonedAt !== null) return { links: [], text: 'The run did not finish' };
  if (summary.status === 'in_progress') {
    return { links: [], text: 'Capture in progress: snapshots are still uploading.' };
  }
  const { errorCount, deniedCount } = summary;
  const errors = `${plural(errorCount, 'snapshot')} failed to render`;
  const denied = `${changesAndRemovals(deniedCount, removals(snapshots, 'denied'))} denied`;
  return {
    links: [
      ...(errorCount > 0 ? [{ filter: 'error', text: errors } as const] : []),
      ...(deniedCount > 0 ? [{ filter: 'denied', text: denied } as const] : []),
    ],
    text: finished(item, snapshots),
  };
}
