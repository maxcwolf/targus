import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

import { decodePng } from './decode-png.ts';
import type { Size } from './padded-canvas.ts';
import { makeThumbnail, maxThumbnailSize, thumbnailSize } from './thumbnail.ts';

type Rgba = readonly [number, number, number, number];

function encode({ width, height }: Size, pixelAt: (x: number, y: number) => Rgba): Uint8Array {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) png.data.set(pixelAt(x, y), (y * width + x) * 4);
  }
  // Without filters and hardly compressed: a slow machine would spend the test's time on that.
  return new Uint8Array(PNG.sync.write(png, { filterType: 0, deflateLevel: 1 }));
}

const [red, blue]: [Rgba, Rgba] = [
  [255, 0, 0, 255],
  [0, 0, 255, 255],
];

describe('thumbnailSize', () => {
  it('keeps the shape of the image within the largest thumbnail', () => {
    expect(thumbnailSize({ width: 1179, height: 2556 })).toEqual({ width: 240, height: 520 });
    expect(thumbnailSize({ width: 1280, height: 720 })).toEqual({ width: 480, height: 270 });
  });

  it('keeps the whole screen of the tallest phones, whose tabs are at the bottom', () => {
    expect(thumbnailSize({ width: 816, height: 2260 })).toEqual({ width: 188, height: 520 });
  });

  it('is null for an image so wide that a row of the build page would show a blur', () => {
    for (const [width, height] of [
      [1200, 48],
      [1200, 150],
      [2400, 300],
      [5000, 3],
    ] as const) {
      expect(thumbnailSize({ width, height })).toBeNull();
    }
    expect(thumbnailSize({ width: 1200, height: 220 })).toEqual({ width: 480, height: 88 });
  });

  it('keeps the first screen of a story that is much taller, which would be a sliver', () => {
    expect(thumbnailSize({ width: 1179, height: 9000 })).toEqual({ width: 186, height: 520 });
    expect(thumbnailSize({ width: 100, height: 1000 })).toEqual({ width: 100, height: 280 });
  });

  it('is null for an image that is no larger than a thumbnail', () => {
    expect(thumbnailSize(maxThumbnailSize)).toBeNull();
    expect(thumbnailSize({ width: 10, height: 10 })).toBeNull();
    expect(thumbnailSize({ width: 400, height: maxThumbnailSize.height + 1 })).not.toBeNull();
  });
});

describe('makeThumbnail', () => {
  const double = { width: maxThumbnailSize.width * 2, height: 200 };

  it('gives each pixel the average colour of those it stands for', () => {
    const striped = encode(double, (x) => (x % 2 === 0 ? red : blue));

    const { width, height, data } = decodePng(makeThumbnail(striped) ?? new Uint8Array());

    expect([width, height]).toEqual([480, 100]);
    expect([...data.subarray(0, 4)]).toEqual([128, 0, 128, 255]);
    expect(new Set(new Uint32Array(data.buffer, data.byteOffset, width * height)).size).toBe(1);
  });

  it('keeps what is where, and what is see-through', () => {
    const clear: Rgba = [0, 255, 0, 0];
    const image = encode(double, (x, y) => (x < 480 ? red : y % 2 === 0 ? blue : clear));

    const { data } = decodePng(makeThumbnail(image) ?? new Uint8Array());

    expect([...data.subarray(0, 4)]).toEqual([...red]);
    // The colour of a pixel nobody sees does not count.
    expect([...data.subarray(479 * 4, 480 * 4)]).toEqual([0, 0, 255, 128]);
  });

  it('leaves out what is below the first screen of a tall story', () => {
    const image = encode({ width: 100, height: 1000 }, (_, y) => (y < 280 ? red : blue));

    const { width, height, data } = decodePng(makeThumbnail(image) ?? new Uint8Array());

    expect([width, height]).toEqual([100, 280]);
    expect(new Uint8Array(data)).toEqual(
      Uint8Array.from({ length: 100 * 280 * 4 }, (_, at) => red[at % 4] ?? 0),
    );
  });

  it('is the same for the same image, which its hash depends on', () => {
    const image = encode({ width: 700, height: 300 }, (x, y) => [x % 256, y % 256, 7, 255]);

    expect(makeThumbnail(image)).toEqual(makeThumbnail(image));
  });

  it('is null for an image that is small already', () => {
    expect(makeThumbnail(encode({ width: 3, height: 3 }, () => red))).toBeNull();
  });
});
