import { afterEach, describe, expect, it, vi } from 'vitest';

import { readPixels } from './read-pixels.ts';

// jsdom has neither image decoding nor a canvas: the fake one draws a picture whose every pixel
// has its row in the red channel (row / 256) and in the green one (row % 256).

const width = 2;
const height = 5000;

function fakeContext(): unknown {
  let top = 0;
  return {
    clearRect: () => undefined,
    drawImage: (_image: unknown, _x: number, y: number) => {
      top = -y;
    },
    getImageData: (_x: number, _y: number, w: number, rows: number) => ({
      data: Uint8ClampedArray.from({ length: w * rows * 4 }, (_value, at) => {
        const row = top + Math.floor(at / (w * 4));
        return [Math.floor(row / 256), row % 256, 0, 255][at % 4] ?? 0;
      }),
    }),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('readPixels', () => {
  it('reads a long capture in strips, as a phone has no canvas for all of it', async () => {
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        naturalWidth = width;
        naturalHeight = height;
        decode = (): Promise<void> => Promise.resolve();
      },
    );
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(fakeContext() as null);

    const pixels = await readPixels('/api/images/long');

    expect([pixels.width, pixels.height]).toEqual([width, height]);
    const rowAt = (row: number): number => {
      const at = (row * width + 1) * 4;
      return (pixels.data[at] ?? 0) * 256 + (pixels.data[at + 1] ?? 0);
    };
    expect([0, 2047, 2048, 4095, 4096, 4999].map(rowAt)).toEqual([0, 2047, 2048, 4095, 4096, 4999]);
    const [canvas] = getContext.mock.contexts;
    expect((canvas as HTMLCanvasElement).height).toBeLessThan(height);
  });
});
