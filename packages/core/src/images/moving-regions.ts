import type { IgnoredRegion } from '../contracts/snapshot.ts';
import { decodePng } from './decode-png.ts';
import { ignoreMask } from './ignore-mask.ts';
import type { Bitmap, Size } from './padded-canvas.ts';

/** Movement is looked for in squares of this many pixels; each is grown by one on every side. */
const cellSize = 16;

/** When more of the screen than this moves, what stands still says nothing about the story. */
const maxMovingShare = 0.5;

/** More separate places than this are not a spinner or a caret but a whole screen in motion. */
const maxMovingRegions = 20;

interface Grid extends Size {
  readonly cells: Uint8Array;
}

function sameSize(a: Size, b: Size): boolean {
  return a.width === b.width && a.height === b.height;
}

/** Mark the cell of every pixel that differs between two bitmaps of one size, unless ignored. */
function markMoved(grid: Grid, a: Bitmap, b: Bitmap, ignored: Uint8Array | undefined): void {
  const total = a.width * a.height;
  const before = new Uint32Array(a.data.buffer, a.data.byteOffset, total);
  const after = new Uint32Array(b.data.buffer, b.data.byteOffset, total);
  for (let pixel = 0; pixel < total; pixel += 1) {
    if (before[pixel] === after[pixel] || ignored?.[pixel] === 1) continue;
    const column = Math.floor((pixel % a.width) / cellSize);
    const row = Math.floor(pixel / a.width / cellSize);
    grid.cells[row * grid.width + column] = 1;
  }
}

/** The indexes of the cells around cell `index`, itself included. */
function neighbours({ width, height }: Size, index: number): number[] {
  const column = index % width;
  const row = Math.floor(index / width);
  const near: number[] = [];
  for (let y = Math.max(0, row - 1); y <= Math.min(height - 1, row + 1); y += 1) {
    for (let x = Math.max(0, column - 1); x <= Math.min(width - 1, column + 1); x += 1) {
      near.push(y * width + x);
    }
  }
  return near;
}

/** Every marked cell and the cells around it. */
function grown(grid: Grid): Grid {
  const cells = new Uint8Array(grid.cells.length);
  grid.cells.forEach((moved, index) => {
    if (moved === 1) for (const near of neighbours(grid, index)) cells[near] = 1;
  });
  return { ...grid, cells };
}

/** The bounding box, in cells, of the marked cells connected to `start`, which it unmarks. */
function takeCluster(grid: Grid, start: number): IgnoredRegion {
  let [left, top, right, bottom] = [grid.width, grid.height, 0, 0];
  const queue = [start];
  grid.cells[start] = 0;
  for (let index = queue.pop(); index !== undefined; index = queue.pop()) {
    const column = index % grid.width;
    const row = Math.floor(index / grid.width);
    left = Math.min(left, column);
    right = Math.max(right, column);
    top = Math.min(top, row);
    bottom = Math.max(bottom, row);
    for (const near of neighbours(grid, index)) {
      if (grid.cells[near] !== 1) continue;
      grid.cells[near] = 0;
      queue.push(near);
    }
  }
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** A box of cells in pixels, cut off at the edges of the image. */
function toPixels(box: IgnoredRegion, image: Size): IgnoredRegion {
  const x = box.x * cellSize;
  const y = box.y * cellSize;
  return {
    x,
    y,
    width: Math.min(image.width - x, box.width * cellSize),
    height: Math.min(image.height - y, box.height * cellSize),
  };
}

/**
 * Where an unstable story moved: the rectangles, a little larger than the movement, in which any
 * of the `others` differs from `kept`, the screenshot that is stored. The rest of the screen held
 * still in every shot, so it can be compared with the baseline (ADR 0055). Pixels in `ignored` are
 * not looked at.
 *
 * Empty when the still part cannot be told or says too little: the shots differ in size, more than
 * half of the screen moved, or it moved in too many places.
 */
export function movingRegions(
  kept: Uint8Array,
  others: readonly Uint8Array[],
  ignored: readonly IgnoredRegion[] = [],
): IgnoredRegion[] {
  const image = decodePng(kept);
  const width = Math.ceil(image.width / cellSize);
  const height = Math.ceil(image.height / cellSize);
  const grid: Grid = { width, height, cells: new Uint8Array(width * height) };
  const mask = ignoreMask(image, image, ignored);
  for (const other of others) {
    const shot = decodePng(other);
    if (!sameSize(image, shot)) return [];
    markMoved(grid, image, shot, mask);
  }
  const moving = grown(grid);
  const regions: IgnoredRegion[] = [];
  for (let index = moving.cells.indexOf(1); index !== -1; index = moving.cells.indexOf(1, index)) {
    regions.push(toPixels(takeCluster(moving, index), image));
  }
  const area = regions.reduce((sum, region) => sum + region.width * region.height, 0);
  const tooMuch = area > image.width * image.height * maxMovingShare;
  return tooMuch || regions.length > maxMovingRegions ? [] : regions;
}
