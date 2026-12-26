import { describe, expect, it } from 'vitest';

import { changedRegions, type Pixels, type Region } from './changed-regions.ts';

/** A diff image as pixelmatch draws one: grey, with these areas in pure red. */
function diff(width: number, height: number, red: readonly Region[]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4).fill(230);
  for (const area of red) {
    for (let y = area.y; y < area.y + area.height; y += 1) {
      for (let x = area.x; x < area.x + area.width; x += 1) {
        data.set([255, 0, 0, 255], (y * width + x) * 4);
      }
    }
  }
  return { data, width, height };
}

describe('changedRegions', () => {
  it('finds nothing in an image without a change', () => {
    expect(changedRegions(diff(64, 64, []))).toEqual([]);
  });

  it('boxes each group of changes to the pixel, from the top down', () => {
    const low = { x: 100, y: 200, width: 1, height: 1 };
    const high = { x: 10, y: 20, width: 30, height: 5 };

    expect(changedRegions(diff(256, 256, [low, high]))).toEqual([high, low]);
  });

  it('takes changes next to each other as one, in every direction', () => {
    const dots = [
      { x: 50, y: 50, width: 1, height: 1 },
      { x: 66, y: 66, width: 1, height: 1 },
      { x: 50, y: 82, width: 1, height: 1 },
    ];

    expect(changedRegions(diff(256, 256, dots))).toEqual([{ x: 50, y: 50, width: 17, height: 33 }]);
  });

  it('does not join the right edge to the left one of the row below', () => {
    const right = { x: 255, y: 0, width: 1, height: 1 };
    const left = { x: 0, y: 20, width: 1, height: 1 };

    expect(changedRegions(diff(256, 256, [right, left]))).toEqual([right, left]);
  });

  it('leaves out the yellow of anti-aliasing', () => {
    const pixels = diff(32, 32, []);
    pixels.data.set([255, 255, 0, 255], 40);

    expect(changedRegions(pixels)).toEqual([]);
  });
});
