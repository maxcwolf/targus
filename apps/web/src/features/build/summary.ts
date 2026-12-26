import { type BuildWithSummary, isReviewable, type Snapshot } from '@targus/core/browser';

import { plural, storyLabel } from '../../components/format.ts';
import { changesAndRemovals } from './removals.ts';

/** The one-line status under the build header. */
export interface SummaryLine {
  /** "2 stories failed to render", for the page to link to those stories; null when none did. */
  readonly errors: string | null;
  /** The rest of the line; empty when the errors are all there is to say. */
  readonly text: string;
}

function decisions(
  { summary, counts }: BuildWithSummary,
  snapshots: readonly Snapshot[],
): string[] {
  const { status, pendingCount, deniedCount } = summary;
  if (status === 'accepted') return ['All changes approved'];
  if (status === 'passed') {
    return [counts.quarantined > 0 ? 'Nothing to review' : 'No visual changes'];
  }
  const removals = (review: Snapshot['review']): number =>
    snapshots.filter((s) => s.state === 'removed' && isReviewable(s) && s.review === review).length;
  const [denied, pending] = [removals('denied'), removals('pending')];
  return [
    deniedCount > 0 ? `${changesAndRemovals(deniedCount, denied)} denied` : '',
    pendingCount > 0 ? `${changesAndRemovals(pendingCount, pending)} awaiting review` : '',
  ];
}

function finished(item: BuildWithSummary, snapshots: readonly Snapshot[]): string {
  const { build, counts } = item;
  const outcome = build.firstBuild
    ? [
        `First build: ${plural(counts.new, 'snapshot')} ${counts.new === 1 ? 'is' : 'are'} now the baseline`,
      ]
    : decisions(item, snapshots);
  const saysRemoved = outcome.some((part) => part.includes('removed'));
  return [
    ...outcome,
    counts.removed > 0 && !saysRemoved ? `${String(counts.removed)} removed` : '',
    counts.skipped > 0 ? `${String(counts.skipped)} skipped` : '',
    counts.quarantined > 0 ? `${String(counts.quarantined)} quarantined` : '',
  ]
    .filter((part) => part !== '')
    .join(', ');
}

/** `snapshots` are the build's, to tell the changes that wait from the removals that do. */
export function summaryLine(item: BuildWithSummary, snapshots: readonly Snapshot[]): SummaryLine {
  const { build, summary } = item;
  if (build.abandonedAt !== null) return { errors: null, text: 'The run did not finish' };
  if (summary.status === 'in_progress') {
    return { errors: null, text: 'Capture in progress: snapshots are still uploading.' };
  }
  const { errorCount } = summary;
  return {
    errors: errorCount > 0 ? `${storyLabel(errorCount)} failed to render` : null,
    text: finished(item, snapshots),
  };
}
