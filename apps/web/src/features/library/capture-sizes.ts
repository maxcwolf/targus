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

/** No device's screen is this many times taller than wide. */
const tallestScreen = 2.4;
/** How many times taller than wide a phone's screen is, about: 2.17 for an iPhone, 2.22 for a Pixel. */
const phoneScreen = 2.2;

/** What of a capture is in sight at once: all of it, or of one taller than any screen, a screen. */
export function firstScreen({ width, height }: Size): Size {
  const isLonger = height > tallestScreen * width;
  return { width, height: isLonger ? Math.ceil(phoneScreen * width) : height };
}

/**
 * The widest width and the tallest height of the sizes: what has to fit for all of them to. Of a
 * story that was captured taller than its screen (ADR 0071) only the first screen has to, or it
 * would be a sliver, and so would every capture beside it.
 */
export function bounds(sizes: readonly Size[]): Size {
  return {
    width: Math.max(...sizes.map(({ width }) => width)),
    height: Math.max(...sizes.map((size) => firstScreen(size).height)),
  };
}

/** Whether a screen is a modern phone's: tall, with round corners. An iPad or iPhone SE is not. */
export function isTall({ width, height }: Size): boolean {
  return Math.max(width, height) / Math.min(width, height) > 1.9;
}

/** What iOS keeps free above and below an app, in points. */
export interface SafeArea {
  readonly top: number;
  readonly bottom: number;
}

/** The status bar's height by that of the screen, for iPhones held upright, in points. */
const statusBars: ReadonlyMap<number, number> = new Map([
  [812, 50],
  [844, 47],
  [852, 59],
  [874, 62],
  [896, 48],
  [912, 68],
  [926, 47],
  [932, 59],
  [956, 62],
]);

/**
 * What of a phone's screen a story does not get: a Storybook on the device draws between the status
 * bar and the home indicator, so its capture has both. Null for a screen that has neither, and for
 * one that is not an iPhone's.
 */
export function safeArea({ width, height }: Size): SafeArea | null {
  const top = height > width ? statusBars.get(Math.round(height)) : undefined;
  return top === undefined ? null : { top, bottom: 34 };
}
