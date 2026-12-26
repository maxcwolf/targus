// The public face of features/snapshot: other features and app/ import from here only
// (.dependency-cruiser.cjs `web-features-through-index`, ADR 0019).
export { type SnapshotSearch, validateSnapshotSearch } from './search.ts';
export { SnapshotPage } from './SnapshotPage.tsx';
