import type { Clipped, IgnoredRegion } from '@targus/core';

// How every database stores the parts of a snapshot that have no column of their own: JSON text, or
// null for none, so that the rows without any (most of them) cost no space. The contract validated
// them on the way in.

export function encodeIgnoredRegions(regions: readonly IgnoredRegion[]): string | null {
  return regions.length === 0 ? null : JSON.stringify(regions);
}

export function decodeIgnoredRegions(text: string | null): IgnoredRegion[] {
  return text === null ? [] : (JSON.parse(text) as IgnoredRegion[]);
}

export function encodeClipped(clipped: Clipped | null): string | null {
  return clipped === null ? null : JSON.stringify(clipped);
}

export function decodeClipped(text: string | null): Clipped | null {
  return text === null ? null : (JSON.parse(text) as Clipped);
}
