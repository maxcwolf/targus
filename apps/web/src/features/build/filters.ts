import { isReviewable, isSetAside, needsReview, type Snapshot } from '@targus/core/browser';

import { hasUnresolvedComments } from '../comments/index.ts';
import { matchesQuery } from './stories.ts';

export { isReviewable };

/** Every `?filter=` value. */
const snapshotFilters = [
  'all',
  'changes',
  'approved',
  'denied',
  'unreviewed',
  'error',
  'new',
  'removed',
  'changed',
  'unstable',
  'skipped',
  'unresolved',
  'quarantined',
] as const;
export type SnapshotFilter = (typeof snapshotFilters)[number];

/** The `?filter=` and `?q=` search params shared by the build and snapshot routes. */
export interface FilterSearch {
  readonly filter?: SnapshotFilter;
  /** What to look for in the stories' names. */
  readonly q?: string | undefined;
}

/** Captions of the filters in the build page's counter rows. */
const labels: Record<SnapshotFilter, string> = {
  all: 'Snapshots',
  changes: 'Changes',
  approved: 'Approved',
  denied: 'Denied',
  unreviewed: 'Unreviewed',
  error: 'Errors',
  new: 'New',
  removed: 'Removed',
  changed: 'Changed',
  unstable: 'Unstable',
  skipped: 'Skipped',
  unresolved: 'Unresolved',
  quarantined: 'Quarantined',
};

/** The big counters, and the smaller "More" filters under them. */
export const counterFilters = [
  'all',
  'changes',
  'approved',
  'denied',
  'unreviewed',
  'error',
] as const;
export const moreFilters = [
  'new',
  'removed',
  'changed',
  'unstable',
  'skipped',
  'unresolved',
  'quarantined',
] as const;

/** Most builds have none of these, so their filters are shown only when there are some. */
const rareFilters: readonly SnapshotFilter[] = [
  'error',
  'unstable',
  'skipped',
  'unresolved',
  'quarantined',
];

const predicates: Record<SnapshotFilter, (snapshot: Snapshot) => boolean> = {
  changes: (s) => needsReview(s.state),
  unreviewed: (s) => isReviewable(s) && s.review === 'pending',
  approved: (s) => isReviewable(s) && s.review === 'approved',
  denied: (s) => isReviewable(s) && s.review === 'denied',
  error: (s) => s.state === 'error',
  new: (s) => s.state === 'new',
  removed: (s) => s.state === 'removed',
  changed: (s) => s.state === 'changed',
  unstable: (s) => s.state === 'unstable',
  skipped: (s) => s.state === 'skipped',
  unresolved: hasUnresolvedComments,
  quarantined: isSetAside,
  // What this build captured, as `snapshotCount` counts it; the others have their own filter.
  all: (s) => s.state !== 'removed' && s.state !== 'skipped',
};

function isFilter(value: unknown): value is SnapshotFilter {
  return snapshotFilters.some((filter) => filter === value);
}

/**
 * TanStack Router `validateSearch` for both routes: unknown filters and an empty query are dropped.
 */
export function validateFilterSearch(search: Record<string, unknown>): FilterSearch {
  const { filter, q } = search;
  const query = typeof q === 'string' ? q : '';
  return {
    ...(isFilter(filter) ? { filter } : {}),
    ...(query.trim() === '' ? {} : { q: query }),
  };
}

/**
 * Whether the filter shows the snapshot. One that is set aside, since its story is quarantined, is
 * under Quarantined only, as the build counts it.
 */
export function matchesFilter(snapshot: Snapshot, filter: SnapshotFilter): boolean {
  if (filter !== 'all' && isSetAside(snapshot)) return filter === 'quarantined';
  return predicates[filter](snapshot);
}

/** Whether the snapshot waits for a reviewer. */
export function isUnreviewed(snapshot: Snapshot): boolean {
  return matchesFilter(snapshot, 'unreviewed');
}

/**
 * Without `?filter=`, open on what needs someone: the stories that failed to render, which fail the
 * build, then the unreviewed changes, then the denied ones, else every story.
 */
export function effectiveFilter(
  filter: SnapshotFilter | undefined,
  snapshots: readonly Snapshot[],
): SnapshotFilter {
  if (filter) return filter;
  if (snapshots.some((s) => matchesFilter(s, 'error'))) return 'error';
  if (snapshots.some(isUnreviewed)) return 'unreviewed';
  return snapshots.some((s) => matchesFilter(s, 'denied')) ? 'denied' : 'all';
}

/**
 * The filter that shows what a finished review decided: the changes, or the removed stories where a
 * reviewer had to confirm those, which are most of such a build.
 */
export function reviewedFilter(snapshots: readonly Snapshot[]): SnapshotFilter {
  const removals = snapshots.some((s) => predicates.removed(s) && isReviewable(s));
  return removals ? 'removed' : 'changes';
}

export interface FilterTab {
  readonly id: SnapshotFilter;
  readonly label: string;
  readonly count: number;
}

/** The filters to offer, with how many snapshots each shows. */
export function filterTabs(
  snapshots: readonly Snapshot[],
  ids: readonly SnapshotFilter[],
  active: SnapshotFilter,
): FilterTab[] {
  return ids
    .map((id) => ({
      id,
      label: labels[id],
      count: snapshots.filter((s) => matchesFilter(s, id)).length,
    }))
    .filter(({ id, count }) => count > 0 || id === active || !rareFilters.includes(id));
}

/**
 * The snapshots `j`/`k` step through: the matches of the filter and the search in build order, plus
 * the snapshot being viewed even when a decision just moved it out of the filter, so its neighbours
 * stay put.
 */
export function navigationList(
  snapshots: readonly Snapshot[],
  filter: SnapshotFilter,
  currentId: string,
  query = '',
): Snapshot[] {
  return snapshots.filter(
    (s) => s.id === currentId || (matchesFilter(s, filter) && matchesQuery(s, query)),
  );
}
