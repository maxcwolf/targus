import type { BuildWithSummary, SnapshotCounts } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { changeCount, plural, snapshotCount } from '../../components/format.ts';

/**
 * "6 changes · 1 new · 1 removed": changes are changed plus new, as on the build page. A line
 * break never parts a number from its word.
 */
function countsLine(counts: SnapshotCounts): string {
  const extras = [
    [counts.new, 'new'],
    [counts.removed, 'removed'],
    [counts.skipped, 'skipped'],
    [counts.unstable, 'unstable'],
    [counts.quarantined, 'quarantined'],
    [counts.error, counts.error === 1 ? 'error' : 'errors'],
  ] as const;
  const some = extras
    .filter(([count]) => count > 0)
    .map(([count, word]) => `${count}\u00a0${word}`);
  return [plural(changeCount(counts), 'change'), ...some].join(' · ');
}

/** What the build found, then how many snapshots it took. One without results says why. */
export function BuildCounts({ item }: { readonly item: BuildWithSummary }): ReactElement {
  const { build, counts } = item;
  if (build.abandonedAt !== null) {
    return <span className="build-counts lighter">The run did not finish</span>;
  }
  if (build.status === 'in_progress')
    return <span className="build-counts lighter">Capturing…</span>;
  return (
    <span className="build-counts">
      <span className={counts.error > 0 ? 'counts-line has-error' : 'counts-line'}>
        {countsLine(counts)}
      </span>
      <span className="lighter">
        {build.firstBuild ? 'First build · ' : null}
        {plural(snapshotCount(counts), 'snapshot')}
      </span>
    </span>
  );
}
