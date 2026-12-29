import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

import type { Tile, TilePlan } from '../full-height/plan-tiles.ts';
import type { Bitmap } from './padded-canvas.ts';

/** A tile of the plan and its screenshot. */
export interface ShotTile {
  readonly tile: Tile;
  readonly image: Bitmap;
}

/** A shadow or a smoothed edge is drawn a little differently at another place on the screen. */
const seamThreshold = 0.2;

/** How many of the pixels two tiles share may differ all the same. */
const maxSeamShare = 0.01;

/** The bytes of the rows of the whole image from `from` to `to`, as `shot` has them. */
function rowsOf({ tile, image }: ShotTile, from: number, to: number): Uint8Array {
  const rowBytes = image.width * 4;
  return image.data.subarray((from - tile.offset) * rowBytes, (to - tile.offset) * rowBytes);
}

/**
 * Whether two neighbours show the same in the rows they share. When they do not, the story had not
 * moved yet, moved too far, or changed in between, and the joined image would be wrong (ADR 0071).
 */
export function tilesAgree(upper: ShotTile, lower: ShotTile): boolean {
  const { width, height } = upper.image;
  if (lower.image.width !== width || lower.image.height !== height) return false;
  const [from, to] = [lower.tile.from, upper.tile.to];
  const differing = pixelmatch(
    rowsOf(upper, from, to),
    rowsOf(lower, from, to),
    undefined,
    width,
    to - from,
    { threshold: seamThreshold, includeAA: true },
  );
  return differing <= width * (to - from) * maxSeamShare;
}

/** One PNG of a tall story from its screenshots, all of one size. */
export function joinTiles(shots: readonly ShotTile[], plan: TilePlan): Uint8Array {
  const width = shots[0]?.image.width ?? 0;
  const joined = new PNG({ width, height: plan.height });
  for (const shot of shots) {
    const { from, to } = shot.tile;
    joined.data.set(rowsOf(shot, from, to), from * width * 4);
  }
  return new Uint8Array(PNG.sync.write(joined));
}
