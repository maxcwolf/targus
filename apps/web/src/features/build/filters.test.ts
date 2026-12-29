import type { Snapshot } from '@targus/core/browser';
import { describe, expect, it } from 'vitest';

import { initialSnapshots, prBuild } from '../../test/fixtures.ts';
import {
  counterFilters,
  effectiveFilter,
  filterTabs,
  moreFilters,
  navigationList,
  validateFilterSearch,
} from './filters.ts';

const ofPrBuild = (): Snapshot[] => initialSnapshots().filter((s) => s.buildId === prBuild.id);

describe('validateFilterSearch', () => {
  it('keeps only known filters from the search string', () => {
    expect(validateFilterSearch({ filter: 'new' })).toEqual({ filter: 'new' });
    expect(validateFilterSearch({ filter: 'error' })).toEqual({ filter: 'error' });
    expect(validateFilterSearch({ filter: 'bogus' })).toEqual({});
    expect(validateFilterSearch({})).toEqual({});
  });

  it('keeps what is searched for', () => {
    expect(validateFilterSearch({ q: 'button dark' })).toEqual({ q: 'button dark' });
    expect(validateFilterSearch({ q: '  ' })).toEqual({});
    expect(validateFilterSearch({ q: ['x'] })).toEqual({});
  });
});

describe('effectiveFilter', () => {
  it('opens on the errors, then the unreviewed changes, then everything', () => {
    expect(effectiveFilter(undefined, initialSnapshots())).toBe('error');
    expect(effectiveFilter(undefined, ofPrBuild())).toBe('unreviewed');
    expect(effectiveFilter(undefined, [])).toBe('all');
    const [first, ...rest] = ofPrBuild().map((s) => ({ ...s, review: 'approved' as const }));
    if (!first) throw new Error('expected a snapshot');
    expect(effectiveFilter(undefined, [first, ...rest])).toBe('all');
    const denied = { ...first, state: 'changed', review: 'denied' } as const;
    expect(effectiveFilter(undefined, [denied, ...rest])).toBe('denied');
    expect(effectiveFilter('removed', initialSnapshots())).toBe('removed');
  });
});

describe('filterTabs', () => {
  const labels = (snapshots: Snapshot[], active: 'all' | 'skipped' = 'all'): string[] =>
    filterTabs(snapshots, [...counterFilters, ...moreFilters], active).map(
      ({ count, label }) => `${String(count)} ${label}`,
    );

  it('counts what was captured, and leaves the removed ones to their own filter', () => {
    expect(labels(ofPrBuild())).toEqual([
      '4 Snapshots',
      '3 Changes',
      '1 Approved',
      '0 Denied',
      '2 Unreviewed',
      '1 New',
      '1 Removed',
      '2 Changed',
    ]);
  });

  it('offers errors, unstable and skipped stories only when there are some, or it is on', () => {
    expect(labels(initialSnapshots())).toEqual(
      expect.arrayContaining(['1 Errors', '1 Unstable']) as string[],
    );
    expect(labels(initialSnapshots())).not.toContain('0 Skipped');
    expect(labels(initialSnapshots(), 'skipped')).toContain('0 Skipped');
  });
});

describe('navigationList', () => {
  it('steps through the matches of the filter and the search, and keeps the current one', () => {
    const ids = navigationList(ofPrBuild(), 'changes', 'snap-new', 'button').map((s) => s.id);
    expect(ids).toEqual(['snap-new', 'snap-changed']);
  });
});
