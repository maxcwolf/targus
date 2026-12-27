/** One screenshot of a tall story, in image pixels. */
export interface Tile {
  /** How far the story is moved up for it: the row of the image that its first row is. */
  readonly offset: number;
  /** The rows of the image that are taken from it, the last one not included. */
  readonly from: number;
  readonly to: number;
}

export interface TilePlan {
  /** The height of the whole image. */
  readonly height: number;
  readonly tiles: readonly Tile[];
}

export interface PlanTilesInput {
  /** The height of a screenshot. */
  readonly screen: number;
  /** How much taller than the screen the image is. */
  readonly extra: number;
  /** The rows at the top and the bottom of a screenshot that do not move with the story. */
  readonly top: number;
  readonly bottom: number;
  /** The rows that two neighbours both show, at least. */
  readonly shared: number;
}

/**
 * The screenshots that make up an image `extra` rows taller than the screen (ADR 0071). Each leaves
 * its edges out, but for the top of the first and the bottom of the last, which is aligned to the
 * end of the image and so shares more rows with its neighbour than the others do.
 */
export function planTiles({ screen, extra, top, bottom, shared }: PlanTilesInput): TilePlan {
  const advance = Math.max(1, screen - top - bottom - shared);
  const offsets: number[] = [];
  for (let offset = 0; offset < extra; offset += advance) offsets.push(offset);
  offsets.push(extra);
  const tiles = offsets.map((offset, index) => ({
    offset,
    from: index === 0 ? 0 : offset + top,
    to: offset + screen - (index === offsets.length - 1 ? 0 : bottom),
  }));
  return { height: screen + extra, tiles };
}
