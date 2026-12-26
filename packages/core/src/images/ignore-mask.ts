import type { IgnoredRegion } from '../contracts/snapshot.ts';
import type { Size } from './padded-canvas.ts';

/**
 * One byte per canvas pixel for pixelmatch's `ignoreMask`: 1 where a pixel is not compared,
 * because it is outside `overlap` (only one image covers it) or inside one of `regions`. The
 * regions are in pixels from the top left corner, where both images are anchored; the part of one
 * that lies outside the canvas is dropped. Undefined when every pixel is compared.
 */
export function ignoreMask(
  canvas: Size,
  overlap: Size,
  regions: readonly IgnoredRegion[],
): Uint8Array | undefined {
  const { width, height } = canvas;
  const wholeCanvas = overlap.width === width && overlap.height === height;
  if (wholeCanvas && regions.length === 0) return undefined;
  const mask = new Uint8Array(width * height);
  const ignore = (region: IgnoredRegion): void => {
    const right = Math.min(width, region.x + region.width);
    const bottom = Math.min(height, region.y + region.height);
    for (let y = region.y; y < bottom && region.x < right; y += 1) {
      mask.fill(1, y * width + region.x, y * width + right);
    }
  };
  ignore({ x: overlap.width, y: 0, width: width - overlap.width, height });
  ignore({ x: 0, y: overlap.height, width, height: height - overlap.height });
  regions.forEach(ignore);
  return mask;
}
