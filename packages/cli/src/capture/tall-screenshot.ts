import {
  decodePng,
  joinTiles,
  planTiles,
  tilesAgree,
  type ShotTile,
  type Surface,
  type Tile,
  type TilePlan,
} from '@targus/core';

/** Points at the top and bottom that a tile leaves out: the island, the home indicator, corners. */
const edge = 80;
/** Points that neighbours both show, by which they are checked. */
const overlap = 16;
/** How often a tile that does not match its neighbour is taken again. */
const maxRetakes = 2;

/** The tiles of a story whose container is `height` points high, on a screen of `screen` pixels. */
export function planTall(
  { window, container }: Surface,
  height: number,
  screen: number,
  pixelRatio: number,
): TilePlan {
  const pixels = (points: number): number => Math.ceil(points * pixelRatio);
  return planTiles({
    screen,
    extra: Math.round((height - container.height) * pixelRatio),
    // What stands above the container does not move with it.
    top: pixels(Math.max(edge, container.y)),
    bottom: pixels(Math.max(edge, window.height - container.y - container.height)),
    shared: pixels(overlap),
  });
}

/** Moves the story and photographs the screen. */
export interface TileCamera {
  /** Move the story up by this many pixels, and wait until it is drawn there. */
  readonly show: (offset: number) => Promise<unknown>;
  readonly shoot: () => Promise<Uint8Array>;
}

export interface TallImage {
  readonly png: Uint8Array;
  /** Every two neighbours showed the same where they meet: the image is what the story looks like. */
  readonly seamsAgree: boolean;
}

async function shootTile(tile: Tile, camera: TileCamera): Promise<ShotTile> {
  await camera.show(tile.offset);
  return { tile, image: decodePng(await camera.shoot()) };
}

/** Photograph every tile of the plan and join them (ADR 0071). */
export async function shootTall(plan: TilePlan, camera: TileCamera): Promise<TallImage> {
  const shots: ShotTile[] = [];
  let seamsAgree = true;
  for (const tile of plan.tiles) {
    const above = shots.at(-1);
    let shot = await shootTile(tile, camera);
    for (let retakes = 0; above !== undefined && !tilesAgree(above, shot); retakes += 1) {
      if (retakes === maxRetakes) {
        seamsAgree = false;
        break;
      }
      shot = await shootTile(tile, camera);
    }
    shots.push(shot);
  }
  return { png: joinTiles(shots, plan), seamsAgree };
}
