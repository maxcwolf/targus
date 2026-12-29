import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

import { isBlankPng, isBlankScreen } from './is-blank.ts';

/**
 * The PNG as bytes, unfiltered and barely compressed. By default pngjs tries every filter on every row,
 * which takes seconds for a whole screen on a slow machine, and the pixels are the same.
 */
const encode = (png: PNG): Buffer => PNG.sync.write(png, { filterType: 0, deflateLevel: 1 });

type Rgba = readonly [number, number, number, number];

/** A solid PNG whose last pixel is optionally painted another colour. */
function makePng(width: number, height: number, fill: Rgba, lastPixel: Rgba = fill): Uint8Array {
  const png = new PNG({ width, height });
  for (let pixel = 0; pixel < width * height; pixel += 1) png.data.set(fill, pixel * 4);
  png.data.set(lastPixel, (width * height - 1) * 4);
  return new Uint8Array(encode(png));
}

const white: Rgba = [255, 255, 255, 255];

describe('isBlankPng', () => {
  it('is true when every pixel matches the first', () => {
    expect(isBlankPng(makePng(8, 8, white))).toBe(true);
    expect(isBlankPng(makePng(1, 1, [0, 0, 0, 255]))).toBe(true);
  });

  it('is false when one pixel differs', () => {
    expect(isBlankPng(makePng(8, 8, white, [0, 0, 0, 255]))).toBe(false);
  });

  it('compares the alpha channel too', () => {
    expect(isBlankPng(makePng(2, 1, white, [255, 255, 255, 0]))).toBe(false);
  });
});

const phone = [100, 210] as const;
const pad = [140, 200] as const;
const black: Rgba = [0, 0, 0, 255];

/** A white screen as iOS draws it: a clock, the home indicator and rounded corners. */
function screen(
  [width, height]: readonly [number, number],
  ...dots: readonly (readonly [number, number])[]
): Uint8Array {
  const png = new PNG({ width, height });
  png.data.fill(255);
  const chrome = [
    [20, 5],
    [50, height - 3],
    [0, 0],
    [width - 1, 0],
    [1, 190],
    [width - 2, 190],
  ] as const;
  for (const [x, y] of [...chrome, ...dots]) png.data.set(black, (y * width + x) * 4);
  return new Uint8Array(encode(png));
}

/** What iOS keeps for the status bar and for the home indicator, in points, as `safeAreaInsets` has it. */
const safeAreas = [
  { name: 'iPhone 17 and 18 Pro', points: [402, 874], scale: 3, top: 62, bottom: 34 },
  { name: 'iPhone 17 and 18 Pro Max', points: [440, 956], scale: 3, top: 62, bottom: 34 },
  { name: 'iPhone Air', points: [420, 912], scale: 3, top: 68, bottom: 34 },
  { name: 'iPhone 17e', points: [390, 844], scale: 3, top: 47, bottom: 34 },
  { name: 'iPhone 16', points: [393, 852], scale: 3, top: 59, bottom: 34 },
  { name: 'iPhone 13 mini', points: [375, 812], scale: 3, top: 50, bottom: 34 },
  { name: 'iPhone 11', points: [414, 896], scale: 2, top: 48, bottom: 34 },
  { name: 'iPhone SE', points: [375, 667], scale: 2, top: 20, bottom: 0 },
  { name: 'iPad mini (A20 Pro)', points: [756, 1158], scale: 2, top: 32, bottom: 20 },
  { name: 'iPad (A16)', points: [820, 1180], scale: 2, top: 32, bottom: 20 },
] as const;

/** The background of an app that keeps to the safe area, on the white that is behind it. */
function emptyApp({ points, scale, top, bottom }: (typeof safeAreas)[number]): Uint8Array {
  const [width, height] = [points[0] * scale, points[1] * scale];
  const png = new PNG({ width, height });
  png.data.fill(255);
  const cream = Buffer.from([255, 252, 247, 255]);
  png.data.fill(cream, top * scale * width * 4, (height - bottom * scale) * width * 4);
  return new Uint8Array(encode(png));
}

describe('isBlankScreen', () => {
  it.each(safeAreas)('sees past what is behind the status bar of an $name', (device) => {
    expect(isBlankScreen(emptyApp(device))).toBe(true);
  });

  it.each(safeAreas)('sees a line of text at the top of an $name', ({ points, scale, top }) => {
    // The letters of a text of 17 points begin 4 points down, and are 12 tall.
    const baseline = [40 * scale, (top + 16) * scale - 1] as const;
    const size = [points[0] * scale, points[1] * scale] as const;

    expect(isBlankScreen(screen(size, baseline))).toBe(false);
  });

  it('sees past what the system draws', () => {
    for (const size of [phone, pad]) {
      expect(isBlankPng(screen(size))).toBe(false);
      expect(isBlankScreen(screen(size))).toBe(true);
    }
  });

  it('looks higher up on an iPad, whose status bar is a smaller part of the screen', () => {
    expect(isBlankScreen(screen(pad, [20, 8]))).toBe(false);
    expect(isBlankScreen(screen(phone, [20, 8]))).toBe(true);
  });

  it('is false when the story drew anything, up to the edges of its area', () => {
    for (const dot of [
      [50, 100],
      [3, 15],
      [96, 200],
    ] as const) {
      expect(isBlankScreen(screen(phone, dot))).toBe(false);
    }
  });

  it('goes by the size of the screen in the image of a taller story', () => {
    const tall = [100, 1000] as const;
    const size = { width: 100, height: 210 };
    for (const dot of [
      [20, 40],
      [20, 980],
    ] as const) {
      expect(isBlankScreen(screen(tall, dot))).toBe(true);
      expect(isBlankScreen(screen(tall, dot), size)).toBe(false);
    }
    expect(isBlankScreen(screen(tall), size)).toBe(true);
  });
});
