import { type FilterSearch, validateFilterSearch } from '../build/index.ts';

/** The address of a snapshot: where in the review it is, and whether its comments are shown. */
export interface SnapshotSearch extends FilterSearch {
  readonly comments?: 'open' | undefined;
}

/** TanStack Router `validateSearch` for the snapshot route. */
export function validateSnapshotSearch(search: Record<string, unknown>): SnapshotSearch {
  const found = validateFilterSearch(search);
  return search.comments === 'open' ? { ...found, comments: 'open' } : found;
}
