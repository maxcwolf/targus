import { PNG } from 'pngjs';

import { decodePng } from './decode-png.ts';
import type { Size } from './padded-canvas.ts';

type Range = readonly [number, number];
type Rgba = readonly [number, number, number, number];

/**
 * The most pixels a thumbnail has: about twice what a card of the library shows, for sharp
 * screens. A phone's screen becomes 240 wide, and a web page of 1280x720 becomes 480x270.
 */
export const maxThumbnailSize: Size = { width: 480, height: 520 };

/**
 * Of an image that is more times taller than wide, only the top is shown. No phone we know of is as
 * tall: the outer screens of some that fold come close, with 2.77.
 */
const tallestShape = 2.8;

/**
 * The fewest pixels on either side: about twice what the row of a build shows. An image so wide that
 * its thumbnail would be lower, like that of a toolbar, would be a blur there, and is a small file
 * as it is.
 */
const minThumbnailSide = 88;

/** The top of an image that a thumbnail shows: all of it, unless it would be a sliver. */
const shownOf = ({ width, height }: Size): Size => ({
  width,
  height: Math.min(height, Math.round(width * tallestShape)),
});

/** The size of an image's thumbnail, or null when the image is to be shown as it is. */
export function thumbnailSize(image: Size): Size | null {
  if (image.width <= maxThumbnailSize.width && image.height <= maxThumbnailSize.height) return null;
  const { width, height } = shownOf(image);
  const scale = Math.min(1, maxThumbnailSize.width / width, maxThumbnailSize.height / height);
  const size = { width: Math.round(width * scale), height: Math.round(height * scale) };
  return Math.min(size.width, size.height) < minThumbnailSide ? null : size;
}

/** RGBA pixels, row by row, in a view: this loop runs millions of times, and it is fast to read. */
interface Source {
  readonly pixels: DataView;
  readonly width: number;
}

/** The average colour of the pixels from column `x0` to `x1` and row `y0` to `y1`, ends left out. */
function averageOf({ pixels, width }: Source, [x0, x1]: Range, [y0, y1]: Range): Rgba {
  let [red, green, blue, alpha] = [0, 0, 0, 0];
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const at = (y * width + x) * 4;
      const weight = pixels.getUint8(at + 3);
      red += pixels.getUint8(at) * weight;
      green += pixels.getUint8(at + 1) * weight;
      blue += pixels.getUint8(at + 2) * weight;
      alpha += weight;
    }
  }
  const count = (x1 - x0) * (y1 - y0);
  // Pixels nobody sees have no colour.
  return alpha === 0 ? [0, 0, 0, 0] : [red / alpha, green / alpha, blue / alpha, alpha / count];
}

/** The columns, or rows, of `from` that number `index` of `to` stands for. */
const rangeOf = (index: number, from: number, to: number): Range => [
  Math.ceil((index * from) / to),
  Math.ceil(((index + 1) * from) / to),
];

/** What is shown of `image`, in a smaller size: each pixel is the average of those it stands for. */
function downscale(image: PNG, size: Size): PNG {
  const { buffer, byteOffset, byteLength } = image.data;
  const source = { pixels: new DataView(buffer, byteOffset, byteLength), width: image.width };
  const shown = shownOf(image);
  const small = new PNG(size);
  for (let y = 0; y < size.height; y += 1) {
    const rows = rangeOf(y, shown.height, size.height);
    for (let x = 0; x < size.width; x += 1) {
      const color = averageOf(source, rangeOf(x, shown.width, size.width), rows);
      small.data.set(color.map(Math.round), (y * size.width + x) * 4);
    }
  }
  return small;
}

/** The thumbnail of a PNG, as a PNG, or null when the image is to be shown as it is. */
export function makeThumbnail(png: Uint8Array): Uint8Array | null {
  const image = decodePng(png);
  const size = thumbnailSize(image);
  return size === null ? null : new Uint8Array(PNG.sync.write(downscale(image, size)));
}
