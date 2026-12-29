import type { Pixels } from './changed-regions.ts';

/** Read this many rows at a time: Safari on iOS draws nothing on a canvas past 16 megapixels. */
const stripHeight = 2048;

/** The pixels of an image of this site; the browser's cache answers when it is on screen. */
export async function readPixels(url: string): Promise<Pixels> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const { naturalWidth: width, naturalHeight: height } = image;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.min(stripHeight, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser cannot read the image');
  const data = new Uint8ClampedArray(width * height * 4);
  for (let top = 0; top < height; top += stripHeight) {
    context.clearRect(0, 0, width, canvas.height);
    context.drawImage(image, 0, -top);
    const rows = Math.min(stripHeight, height - top);
    data.set(context.getImageData(0, 0, width, rows).data, top * width * 4);
  }
  return { data, width, height };
}
