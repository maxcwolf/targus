import { type Build, displayPixelRatio } from '@targus/core/browser';

/** A width and a height: an image's pixels, or a screen's points. */
export interface Size {
  readonly width: number;
  readonly height: number;
}

/** Until an image has loaded: an iPhone's screen, or a part of a page. */
const assumedPoints = { device: { width: 393, height: 852 }, web: { width: 800, height: 450 } };

/** Whether a build's captures are whole screens of a device, which a bezel can go around. */
export function isDevice(build: Pick<Build, 'platform'>): boolean {
  return build.platform !== 'web';
}

/**
 * A capture's size in the points of its device (or the CSS pixels of its page), which is the size
 * it has in the hand: captures of any pixel ratio compare at one scale in it (ADR 0036).
 */
export function pointSize(
  pixels: Size | undefined,
  build: Pick<Build, 'platform' | 'pixelRatio'>,
): Size {
  if (pixels === undefined) return isDevice(build) ? assumedPoints.device : assumedPoints.web;
  const ratio = displayPixelRatio(build);
  return { width: pixels.width / ratio, height: pixels.height / ratio };
}

/** The widest width and the tallest height of the sizes: what has to fit for all of them to. */
export function bounds(sizes: readonly Size[]): Size {
  return {
    width: Math.max(...sizes.map(({ width }) => width)),
    height: Math.max(...sizes.map(({ height }) => height)),
  };
}

/** Whether a screen is a modern phone's: tall, with round corners. An iPad or iPhone SE is not. */
export function isTall({ width, height }: Size): boolean {
  return Math.max(width, height) / Math.min(width, height) > 1.9;
}
