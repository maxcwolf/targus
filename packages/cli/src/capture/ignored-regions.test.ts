import { describe, expect, it } from 'vitest';

import { ignoredRegions } from './ignored-regions.ts';

const clip = { x: 10, y: 20, width: 100, height: 50 };

describe('ignoredRegions', () => {
  it('moves boxes to the image, in whole device pixels, cut at its edges', () => {
    const boxes = [
      { x: 20.4, y: 30, width: 10.2, height: 5 },
      { x: 0, y: 0, width: 30, height: 25 },
      { x: 100, y: 60, width: 500, height: 500 },
    ];
    expect(ignoredRegions(boxes, clip, 2)).toEqual([
      { x: 20, y: 20, width: 22, height: 10 },
      { x: 0, y: 0, width: 40, height: 10 },
      { x: 180, y: 80, width: 20, height: 20 },
    ]);
  });

  it('leaves out empty boxes, boxes outside the image and boxes inside another', () => {
    const boxes = [
      { x: 10, y: 20, width: 40, height: 40 },
      { x: 15, y: 25, width: 5, height: 5 },
      { x: 30, y: 30, width: 0, height: 0 },
      { x: 500, y: 20, width: 5, height: 5 },
      { x: 0, y: 20, width: 5, height: 5 },
    ];
    expect(ignoredRegions(boxes, clip, 1)).toEqual([{ x: 0, y: 0, width: 40, height: 40 }]);
  });
});
