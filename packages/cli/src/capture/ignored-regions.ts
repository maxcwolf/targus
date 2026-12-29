import type { IgnoredRegion } from '@targus/core';

import type { PageBox } from './web-story-drawing.ts';

const contains = (outer: IgnoredRegion, inner: IgnoredRegion): boolean =>
  outer.x <= inner.x &&
  outer.y <= inner.y &&
  outer.x + outer.width >= inner.x + inner.width &&
  outer.y + outer.height >= inner.y + inner.height;

/** `box` in pixels of an image of `clip`, every pixel it touches included; null when outside. */
function toRegion(box: PageBox, clip: PageBox, pixelRatio: number): IgnoredRegion | null {
  const left = Math.max(0, Math.floor((box.x - clip.x) * pixelRatio));
  const top = Math.max(0, Math.floor((box.y - clip.y) * pixelRatio));
  const right = Math.ceil(Math.min(clip.width, box.x + box.width - clip.x) * pixelRatio);
  const bottom = Math.ceil(Math.min(clip.height, box.y + box.height - clip.y) * pixelRatio);
  if (box.width <= 0 || box.height <= 0 || right <= left || bottom <= top) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * The boxes of ignored elements as regions of the image a capture of `clip` gives. One inside
 * another is left out.
 */
export function ignoredRegions(
  boxes: readonly PageBox[],
  clip: PageBox,
  pixelRatio: number,
): IgnoredRegion[] {
  const regions: IgnoredRegion[] = [];
  for (const box of boxes) {
    const region = toRegion(box, clip, pixelRatio);
    if (region !== null && !regions.some((known) => contains(known, region))) regions.push(region);
  }
  return regions;
}
