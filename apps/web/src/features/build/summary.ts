import type { BuildWithSummary } from '@targus/core/browser';

import { plural, storyLabel } from '../../components/format.ts';

/** The one-line status under the build header. */
export interface SummaryLine {
  /** "2 stories failed to render", for the page to link to those stories; null when none did. */
  readonly errors: string | null;
  /** The rest of the line; empty when the errors are all there is to say. */
  readonly text: string;
}

function decisions({ summary }: BuildWithSummary): string[] {
  const { status, pendingCount, deniedCount } = summary;
  if (status === 'accepted') return ['All changes approved'];
  if (status === 'passed') return ['No visual changes'];
  return [
    deniedCount > 0 ? `${plural(deniedCount, 'change')} denied` : '',
    pendingCount > 0 ? `${plural(pendingCount, 'change')} awaiting review` : '',
  ];
}

function finished(item: BuildWithSummary): string {
  const { build, counts } = item;
  const outcome = build.firstBuild
    ? [`First build: ${storyLabel(counts.new)} ${counts.new === 1 ? 'is' : 'are'} now the baseline`]
    : decisions(item);
  return [
    ...outcome,
    counts.removed > 0 ? `${String(counts.removed)} removed` : '',
    counts.skipped > 0 ? `${String(counts.skipped)} skipped` : '',
    counts.quarantined > 0 ? `${String(counts.quarantined)} quarantined` : '',
  ]
    .filter((part) => part !== '')
    .join(', ');
}

export function summaryLine(item: BuildWithSummary): SummaryLine {
  const { build, summary } = item;
  if (build.abandonedAt !== null) return { errors: null, text: 'The run did not finish' };
  if (summary.status === 'in_progress') {
    return { errors: null, text: 'Capture in progress: snapshots are still uploading.' };
  }
  const { errorCount } = summary;
  return {
    errors: errorCount > 0 ? `${storyLabel(errorCount)} failed to render` : null,
    text: finished(item),
  };
}
