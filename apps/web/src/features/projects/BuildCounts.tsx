import type { BuildWithSummary } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { changeCount, plural, snapshotCount } from '../../components/format.ts';

/**
 * "6 changes (1 new), 1 removed": changes are changed plus new, as on the build page. All is new in a
 * first build, which changed nothing. A line break never parts a number from its word.
 */
function countsLine({ build, counts }: BuildWithSummary): string {
  const added = counts.new > 0 ? ` (${counts.new}\u00a0new)` : '';
  const changes = `${plural(changeCount(counts), 'change')}${added}`;
  const extras = [
    [counts.removed, 'removed'],
    [counts.skipped, 'skipped'],
    [counts.unstable, 'unstable'],
    [
      counts.quarantined,
      counts.quarantined === 1 ? 'quarantined snapshot' : 'quarantined snapshots',
    ],
    [counts.error, counts.error === 1 ? 'error' : 'errors'],
  ] as const;
  const some = extras
    .filter(([count]) => count > 0)
    .map(([count, word]) => `${count}\u00a0${word}`);
  return [build.firstBuild ? 'First build' : changes, ...some].join(', ');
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
        {countsLine(item)}
      </span>
      <span className="lighter">{plural(snapshotCount(counts), 'snapshot')}</span>
    </span>
  );
}
