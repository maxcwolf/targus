import type { Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import {
  counterFilters,
  type FilterTab,
  filterTabs,
  moreFilters,
  type SnapshotFilter,
} from './filters.ts';
import './BuildCounters.css';

export interface BuildCountersProps {
  readonly snapshots: readonly Snapshot[];
  readonly active: SnapshotFilter;
  readonly onSelect: (filter: SnapshotFilter) => void;
}

function Counter({
  tab,
  active,
  onSelect,
  small,
}: {
  readonly tab: FilterTab;
  readonly active: boolean;
  readonly onSelect: (filter: SnapshotFilter) => void;
  readonly small: boolean;
}): ReactElement {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={`${small ? 'more-filter' : 'counter'} counter-${tab.id}`}
      onClick={() => {
        onSelect(tab.id);
      }}
    >
      <span className="counter-value">{tab.count}</span>{' '}
      <span className="counter-caption">{tab.label}</span>
    </button>
  );
}

/**
 * "355 Snapshots · 6 Changes · 2 Approved · 1 Denied · 3 Unreviewed": the counters are the
 * filters. New, Removed, Changed and the like sit under them as smaller ones.
 */
export function BuildCounters({ snapshots, active, onSelect }: BuildCountersProps): ReactElement {
  return (
    <div role="group" aria-label="Filter snapshots" className="counters">
      <div className="counter-row">
        {filterTabs(snapshots, counterFilters, active).map((tab) => (
          <Counter
            key={tab.id}
            tab={tab}
            active={tab.id === active}
            onSelect={onSelect}
            small={false}
          />
        ))}
      </div>
      <div className="more-row">
        <span className="lighter">More:</span>
        {filterTabs(snapshots, moreFilters, active).map((tab) => (
          <Counter key={tab.id} tab={tab} active={tab.id === active} onSelect={onSelect} small />
        ))}
      </div>
    </div>
  );
}
