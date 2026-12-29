import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

import { gestureHandleRegions, homeIndicatorRegions } from './device-screen.ts';
import { diffImages } from './diff-images.ts';

/** Where simulators of iOS 18.3 draw the indicator: first column and row, width and height. */
const measured = [
  { name: 'iPhone 16e', screen: [1170, 2532], bar: [377, 2493, 417, 15] },
  { name: 'iPhone 16', screen: [1179, 2556], bar: [380, 2517, 420, 15] },
  { name: 'iPhone 16 Pro Max', screen: [1320, 2868], bar: [425, 2829, 471, 15] },
  { name: 'iPad mini (A17 Pro)', screen: [1488, 2266], bar: [471, 2240, 546, 11] },
  { name: 'iPad Pro 11-inch (M4)', screen: [1668, 2420], bar: [561, 2394, 546, 11] },
  { name: 'iPad Air 13-inch (M4)', screen: [2064, 2752], bar: [717, 2726, 630, 11] },
] as const;

/** A white screen with one bar on it. */
function withBar(
  [width, height]: readonly [number, number],
  [x, y, barWidth, barHeight]: readonly [number, number, number, number],
  shade: number,
): Uint8Array {
  const png = new PNG({ width, height });
  png.data.fill(255);
  for (let row = y; row < y + barHeight; row += 1) {
    for (let column = x; column < x + barWidth; column += 1) {
      png.data.set([shade, shade, shade, 255], (row * width + column) * 4);
    }
  }
  // Without filters and hardly compressed: a slow machine would spend the test's time on that.
  return new Uint8Array(PNG.sync.write(png, { filterType: 0, deflateLevel: 1 }));
}

describe('homeIndicatorRegions', () => {
  it.each(measured)('covers the indicator of an $name, closely', ({ screen, bar }) => {
    const [region] = homeIndicatorRegions({ width: screen[0], height: screen[1] });
    const [x, y, width, height] = bar;

    expect(region).toBeDefined();
    if (region === undefined) return;
    const before = { left: x - region.x, top: y - region.y };
    const after = {
      right: region.x + region.width - (x + width),
      bottom: region.y + region.height - (y + height),
    };
    for (const room of Object.values({ ...before, ...after })) {
      expect(room).toBeGreaterThanOrEqual(1);
      expect(room).toBeLessThanOrEqual(8);
    }
  });

  it('is empty for a home button, a sideways screen and an unknown size', () => {
    for (const [width, height] of [
      [750, 1334],
      [1242, 2208],
      [1620, 2160],
      [2556, 1179],
      [1000, 1000],
    ] as const) {
      expect(homeIndicatorRegions({ width, height })).toEqual([]);
    }
  });

  it('scales with the pixels of an older iPhone', () => {
    expect(homeIndicatorRegions({ width: 828, height: 1792 })).toEqual([
      { x: 263, y: 1763, width: 302, height: 16 },
    ]);
  });

  it('makes a story whose indicator changed shade equal to its baseline', () => {
    // The shape of a phone at a quarter of its size, so that the images are quick to compare.
    const screen = [300, 650] as const;
    const bar = [98, 624, 107, 10] as const;
    const grey = withBar(screen, bar, 103);
    const black = withBar(screen, bar, 0);
    const ignoredRegions = homeIndicatorRegions({ width: 300, height: 650 });

    expect(diffImages(grey, black).differingPixels).toBeGreaterThan(1000);
    expect(diffImages(grey, black, { ignoredRegions }).differingPixels).toBe(0);
  });
});

describe('gestureHandleRegions', () => {
  // Computed from the Android source: nobody has measured one (ADR 0072).
  it.each([
    [{ width: 1080, height: 2400 }, 420, { x: 395, y: 2360, width: 290, height: 17 }],
    [{ width: 1344, height: 2992 }, 480, { x: 507, y: 2947, width: 330, height: 18 }],
    [{ width: 1440, height: 3120 }, 560, { x: 528, y: 3068, width: 384, height: 20 }],
  ])('covers the handle of a phone of %j at %i dpi', (screen, density, region) => {
    expect(gestureHandleRegions(screen, density)).toEqual([region]);
  });

  it('is empty for a tablet, and for a phone on its side', () => {
    expect(gestureHandleRegions({ width: 1600, height: 2560 }, 320)).toEqual([]);
    expect(gestureHandleRegions({ width: 2400, height: 1080 }, 420)).toEqual([]);
  });
});
