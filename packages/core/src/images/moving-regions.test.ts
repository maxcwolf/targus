import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

import { movingRegions } from './moving-regions.ts';

interface Dot {
  readonly x: number;
  readonly y: number;
  readonly size?: number;
}

/** A white screen with black squares on it. */
function screen(dots: readonly Dot[] = [], width = 320, height = 640): Uint8Array {
  const png = new PNG({ width, height });
  png.data.fill(255);
  for (const { x, y, size = 1 } of dots) {
    for (let row = y; row < y + size; row += 1) {
      for (let column = x; column < x + size; column += 1) {
        png.data.set([0, 0, 0, 255], (row * width + column) * 4);
      }
    }
  }
  // Without filters and hardly compressed: a slow machine would spend the test's time on that.
  return new Uint8Array(PNG.sync.write(png, { filterType: 0, deflateLevel: 1 }));
}

describe('movingRegions', () => {
  it('is empty when nothing moved', () => {
    expect(movingRegions(screen([{ x: 5, y: 5 }]), [screen([{ x: 5, y: 5 }])])).toEqual([]);
  });

  it('covers a spinner in every shot, with a margin, as one rectangle', () => {
    const kept = screen([{ x: 160, y: 320, size: 8 }]);
    const others = [screen([{ x: 170, y: 320, size: 8 }]), screen([{ x: 160, y: 335, size: 8 }])];

    expect(movingRegions(kept, others)).toEqual([{ x: 144, y: 304, width: 64, height: 64 }]);
  });

  it('keeps separate places apart and stays inside the image', () => {
    const kept = screen([
      { x: 0, y: 0 },
      { x: 319, y: 639 },
    ]);

    expect(movingRegions(kept, [screen()])).toEqual([
      { x: 0, y: 0, width: 32, height: 32 },
      { x: 288, y: 608, width: 32, height: 32 },
    ]);
  });

  it('looks past what is ignored anyway', () => {
    const kept = screen([{ x: 160, y: 630 }]);

    expect(movingRegions(kept, [screen()], [{ x: 100, y: 620, width: 100, height: 20 }])).toEqual(
      [],
    );
  });

  it('gives up when most of the screen moved, in many places, or it changed size', () => {
    const scattered = Array.from({ length: 40 }, (_, index) => ({
      x: (index % 5) * 64,
      y: Math.floor(index / 5) * 64,
    }));

    expect(movingRegions(screen([{ x: 10, y: 10, size: 200 }]), [screen()])).not.toEqual([]);
    const wide = screen([{ x: 0, y: 0, size: 320 }], 320, 400);
    expect(movingRegions(wide, [screen([], 320, 400)])).toEqual([]);
    expect(movingRegions(screen(scattered), [screen()])).toEqual([]);
    expect(movingRegions(screen(), [screen([], 320, 641)])).toEqual([]);
  });
});
