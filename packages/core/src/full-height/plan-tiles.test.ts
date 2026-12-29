import { describe, expect, it } from 'vitest';

import { planTiles } from './plan-tiles.ts';

/** An iPhone 16: 852 points at 3x, with 80 points left out at each edge and 16 shared. */
const phone = { screen: 2556, top: 240, bottom: 240, shared: 48 };

describe('planTiles', () => {
  it('covers the image without a gap, whatever its height', () => {
    for (const extra of [1, 48, 2028, 2029, 5000, 11_673]) {
      const { height, tiles } = planTiles({ ...phone, extra });
      expect(height).toBe(2556 + extra);
      expect(tiles[0]).toMatchObject({ offset: 0, from: 0 });
      expect(tiles.at(-1)).toMatchObject({ offset: extra, to: height });
      for (const [index, { offset, from, to }] of tiles.entries()) {
        expect(from).toBeGreaterThanOrEqual(offset);
        expect(to).toBeLessThanOrEqual(offset + phone.screen);
        const nextFrom = tiles[index + 1]?.from ?? to - phone.shared;
        expect(to - nextFrom).toBeGreaterThanOrEqual(phone.shared);
      }
    }
  });

  it('leaves out the edges, but for the first and the last row of the image', () => {
    const { tiles } = planTiles({ ...phone, extra: 3000 });
    expect(tiles).toEqual([
      { offset: 0, from: 0, to: 2316 },
      { offset: 2028, from: 2268, to: 4344 },
      { offset: 3000, from: 3240, to: 5556 },
    ]);
  });

  it('leaves out more at the top when something stands above the story', () => {
    const { tiles } = planTiles({ ...phone, top: 600, extra: 900 });
    expect(tiles).toEqual([
      { offset: 0, from: 0, to: 2316 },
      { offset: 900, from: 1500, to: 3456 },
    ]);
  });
});
