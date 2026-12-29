import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

import { planTiles } from '../full-height/plan-tiles.ts';
import { decodePng } from './decode-png.ts';
import { joinTiles, tilesAgree, type ShotTile } from './join-tiles.ts';

const width = 10;
const screen = 60;
const plan = planTiles({ screen, extra: 75, top: 10, bottom: 10, shared: 5 });

/** The colour of a row of the story: every row has its own. */
const rowColor = (row: number): readonly number[] => [
  (row * row * 37) % 240,
  (row * row * 59) % 240,
  (row * 7) % 240,
  255,
];

function paint(png: PNG, row: number, color: readonly number[]): void {
  for (let x = 0; x < png.width; x += 1) png.data.set(color, (row * png.width + x) * 4);
}

/** The screen with the story moved up by `offset`, under a status bar and over an indicator. */
function shoot(index: number, offset = plan.tiles[index]?.offset ?? 0): ShotTile {
  const tile = plan.tiles[index];
  if (tile === undefined) throw new Error(`no tile ${index}`);
  const image = new PNG({ width, height: screen });
  for (let row = 0; row < screen; row += 1) {
    const isEdge = row < 3 || row >= screen - 3;
    paint(image, row, isEdge ? [0, 0, 0, 255] : rowColor(row + offset));
  }
  return { tile, image };
}

const shots = plan.tiles.map((_, index) => shoot(index));

describe('joinTiles', () => {
  it('makes one image of the story, with the edges of the screen at its ends only', () => {
    const joined = decodePng(joinTiles(shots, plan));
    expect([joined.width, joined.height]).toEqual([width, 135]);
    for (let row = 0; row < joined.height; row += 1) {
      const isEdge = row < 3 || row >= joined.height - 3;
      const pixel = [...joined.data.subarray(row * width * 4, row * width * 4 + 4)];
      expect(pixel).toEqual(isEdge ? [0, 0, 0, 255] : rowColor(row));
    }
  });
});

describe('tilesAgree', () => {
  const [first, second] = [shoot(0), shoot(1)];

  it('finds neighbours that show the same rows', () => {
    expect(tilesAgree(first, second)).toBe(true);
    expect(tilesAgree(second, shoot(2))).toBe(true);
  });

  it('tells that the story had not moved, or moved elsewhere', () => {
    expect(tilesAgree(first, shoot(1, 0))).toBe(false);
  });

  it('lets a slightly different shade pass, but not a line that is gone', () => {
    const shade = shoot(1);
    for (let byte = 0; byte < shade.image.data.length; byte += 4) {
      shade.image.data[byte] = Math.min(255, (shade.image.data[byte] ?? 0) + 15);
    }
    expect(tilesAgree(first, shade)).toBe(true);
    const line = shoot(1);
    paint(line.image as PNG, 12, [255, 255, 255, 255]);
    expect(tilesAgree(first, line)).toBe(false);
  });

  it('refuses screenshots of two sizes', () => {
    const small = { tile: second.tile, image: new PNG({ width: 5, height: screen }) };
    expect(tilesAgree(first, small)).toBe(false);
  });
});
