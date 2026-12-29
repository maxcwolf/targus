/** A rectangle in image pixels, from the top left corner. */
export interface Region {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The pixels of a decoded image, four bytes each, as a canvas gives them. */
export interface Pixels {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** pixelmatch draws a change in pure red; everything else is grey or yellow (Stage.tsx). */
function isChange(data: Uint8ClampedArray, at: number): boolean {
  return (data[at] ?? 0) - (data[at + 1] ?? 0) > 128;
}

function grow(bounds: Bounds, other: Bounds): void {
  bounds.left = Math.min(bounds.left, other.left);
  bounds.top = Math.min(bounds.top, other.top);
  bounds.right = Math.max(bounds.right, other.right);
  bounds.bottom = Math.max(bounds.bottom, other.bottom);
}

/** The bounds of the changes in each cell of a grid laid over the image, by cell number. */
function changedCells(pixels: Pixels, cell: number, columns: number): Map<number, Bounds> {
  const cells = new Map<number, Bounds>();
  for (let index = 0; index < pixels.width * pixels.height; index += 1) {
    if (!isChange(pixels.data, index * 4)) continue;
    const x = index % pixels.width;
    const y = Math.floor(index / pixels.width);
    const pixel = { left: x, top: y, right: x + 1, bottom: y + 1 };
    const key = Math.floor(y / cell) * columns + Math.floor(x / cell);
    const bounds = cells.get(key);
    if (bounds) grow(bounds, pixel);
    else cells.set(key, pixel);
  }
  return cells;
}

/** The cells around one, itself included; never one across the image's left or right edge. */
function around(key: number, columns: number): number[] {
  const column = key % columns;
  return [-1, 0, 1]
    .filter((step) => column + step >= 0 && column + step < columns)
    .flatMap((step) => [key - columns + step, key + step, key + columns + step]);
}

/** Take the cell at `key` and every one it touches out of `cells`, as one box. */
function takeGroup(cells: Map<number, Bounds>, key: number, columns: number): Bounds | undefined {
  const group = cells.get(key);
  if (!group) return undefined;
  cells.delete(key);
  const queue = [key];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    for (const near of around(next, columns)) {
      const bounds = cells.get(near);
      if (!bounds) continue;
      grow(group, bounds);
      cells.delete(near);
      queue.push(near);
    }
  }
  return group;
}

/**
 * Where a diff image has changes: a box around each group of changed pixels, from the top down.
 * Changes closer than about a sixteenth of the image's width are one group, so a reworded line of
 * text is one place to look at, not one per letter.
 */
export function changedRegions(pixels: Pixels): readonly Region[] {
  const cell = Math.max(16, Math.round(pixels.width / 16));
  const columns = Math.ceil(pixels.width / cell);
  const cells = changedCells(pixels, cell, columns);
  return [...cells.keys()]
    .map((key) => takeGroup(cells, key, columns))
    .filter((bounds): bounds is Bounds => bounds !== undefined)
    .map(({ left, top, right, bottom }) => ({
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
}
