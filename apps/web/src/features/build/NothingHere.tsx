import { Link } from '@tanstack/react-router';
import type { Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { EmptyState } from '../../components/EmptyState.tsx';
import { isReviewable, type SnapshotFilter } from './filters.ts';

const titles: Record<SnapshotFilter, string> = {
  all: 'No stories in this build',
  changes: 'No changes in this build',
  approved: 'No approved changes',
  denied: 'No denied changes',
  unreviewed: 'No changes to review',
  error: 'No stories failed to render',
  new: 'No new stories',
  removed: 'No removed stories',
  changed: 'No changed stories',
  unstable: 'No unstable stories',
  skipped: 'No skipped stories',
  unresolved: 'No unresolved comments',
  quarantined: 'No quarantined story would hold the check back',
};

function titleOf(filter: SnapshotFilter, query: string, snapshots: readonly Snapshot[]): string {
  if (query !== '') return `No stories here match “${query}”`;
  const reviewed = snapshots.some(isReviewable);
  return filter === 'unreviewed' && reviewed ? 'All changes reviewed' : titles[filter];
}

/** Instead of the table, when nothing matches the filter and the search. */
export function NothingHere(props: {
  readonly buildId: string;
  readonly snapshots: readonly Snapshot[];
  readonly filter: SnapshotFilter;
  readonly query: string;
}): ReactElement {
  const { buildId, snapshots, filter, query } = props;
  return (
    <EmptyState title={titleOf(filter, query, snapshots)}>
      {filter === 'all' ? null : (
        <Link to="/builds/$buildId" params={{ buildId }} search={{ filter: 'all' }}>
          {query === '' ? 'Show all stories' : 'Search all stories'}
        </Link>
      )}
    </EmptyState>
  );
}
