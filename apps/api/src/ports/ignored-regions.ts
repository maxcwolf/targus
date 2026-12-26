import type { IgnoredRegion } from '@targus/core';

// How every database stores a snapshot's ignored regions: JSON text, or null for none, so that the
// rows that ignore nothing (most of them) cost no space.

export function encodeIgnoredRegions(regions: readonly IgnoredRegion[]): string | null {
  return regions.length === 0 ? null : JSON.stringify(regions);
}

/** Reads back what `encodeIgnoredRegions` wrote; the contract validated it on the way in. */
export function decodeIgnoredRegions(text: string | null): IgnoredRegion[] {
  return text === null ? [] : (JSON.parse(text) as IgnoredRegion[]);
}
