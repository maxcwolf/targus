import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

import { isBlankPng, isBlankScreen } from './is-blank.ts';

type Rgba = readonly [number, number, number, number];

/** A solid PNG whose last pixel is optionally painted another colour. */
function makePng(width: number, height: number, fill: Rgba, lastPixel: Rgba = fill): Uint8Array {
  const png = new PNG({ width, height });
  for (let pixel = 0; pixel < width * height; pixel += 1) png.data.set(fill, pixel * 4);
  png.data.set(lastPixel, (width * height - 1) * 4);
  return new Uint8Array(PNG.sync.write(png));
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

describe('isBlankScreen', () => {
  const [width, height] = [100, 200];
  const black: Rgba = [0, 0, 0, 255];

  /** A white screen as iOS draws it: a clock, the home indicator and rounded corners. */
  function screen(...dots: readonly (readonly [number, number])[]): Uint8Array {
    const png = new PNG({ width, height });
    png.data.fill(255);
    const chrome = [
      [20, 5],
      [50, 197],
      [0, 0],
      [99, 0],
      [1, 190],
      [98, 190],
    ] as const;
    for (const [x, y] of [...chrome, ...dots]) png.data.set(black, (y * width + x) * 4);
    return new Uint8Array(PNG.sync.write(png));
  }

  it('sees past what the system draws', () => {
    expect(isBlankPng(screen())).toBe(false);
    expect(isBlankScreen(screen())).toBe(true);
  });

  it('is false when the story drew anything, up to the edges of its area', () => {
    for (const dot of [
      [50, 100],
      [3, 15],
      [96, 191],
    ] as const) {
      expect(isBlankScreen(screen(dot))).toBe(false);
    }
  });
});
