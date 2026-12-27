import { decodePng } from './decode-png.ts';
import { isTallPhone } from './device-screen.ts';
import type { Bitmap, Size } from './padded-canvas.ts';

/** The first and last column and row looked at; the last ones are not. */
interface Area {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

function isOneColor({ data, width, height }: Bitmap, area: Area): boolean {
  const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height);
  const first = pixels[area.top * width + area.left];
  for (let y = area.top; y < area.bottom; y += 1) {
    for (let x = area.left; x < area.right; x += 1) {
      if (pixels[y * width + x] !== first) return false;
    }
  }
  return true;
}

/**
 * True when every pixel of the PNG is the same (RGBA), as when a web story renders nothing. The CLI
 * reports it as `blank` so a reviewer can spot it.
 */
export function isBlankPng(png: Uint8Array): boolean {
  const image = decodePng(png);
  return isOneColor(image, { left: 0, right: image.width, top: 0, bottom: image.height });
}

/**
 * `isBlankPng` for a screenshot of a whole device, which is never one colour: true when the app's
 * own part of it is. The status bar (the top 7% of a tall iPhone, 3% of an iPad or an iPhone with a
 * home button), the bottom 4% (home indicator) and 3% at either side (what is left there of the
 * rounded corners) are not looked at (ADR 0055). `screen` is the size of the screen when the image
 * is that of a taller story, which starts and ends as a screen does (ADR 0071).
 */
export function isBlankScreen(png: Uint8Array, screen?: Size): boolean {
  const image = decodePng(png);
  const { width, height } = screen ?? image;
  return isOneColor(image, {
    left: Math.ceil(width * 0.03),
    right: Math.floor(width * 0.97),
    top: Math.ceil(height * (isTallPhone({ width, height }) ? 0.07 : 0.03)),
    bottom: image.height - Math.ceil(height * 0.04),
  });
}
