import { type Build, displayPixelRatio, type LibraryStory } from '@targus/core/browser';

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

/** An iPhone's screen held upright and the height of its status bar, in points. */
interface IPhone extends Size {
  readonly statusBar: number;
}

/** Those with a home indicator. No two are as wide and differ in height. */
const iPhones: readonly IPhone[] = [
  { width: 375, height: 812, statusBar: 50 },
  { width: 390, height: 844, statusBar: 47 },
  { width: 393, height: 852, statusBar: 59 },
  { width: 402, height: 874, statusBar: 62 },
  { width: 414, height: 896, statusBar: 48 },
  { width: 420, height: 912, statusBar: 68 },
  { width: 428, height: 926, statusBar: 47 },
  { width: 430, height: 932, statusBar: 59 },
  { width: 440, height: 956, statusBar: 62 },
];
/** An iPhone SE is as wide as the smallest of them, with fewer pixels to a point. */
const iPhoneSE = { width: 375, height: 667, pixelRatio: 2 };

/** How tall the iPhone is whose captures are this wide; undefined for any other device. */
function iPhoneHeight(width: number, build: CapturedLibrary['build']): number | undefined {
  if (build.platform !== 'ios') return undefined;
  const isSE = width === iPhoneSE.width && displayPixelRatio(build) === iPhoneSE.pixelRatio;
  return isSE ? iPhoneSE.height : iPhones.find((phone) => phone.width === width)?.height;
}

/** The captures of one library, which are all of one device, and the build that shows them. */
export interface CapturedLibrary {
  readonly build: Pick<Build, 'platform' | 'pixelRatio'>;
  readonly stories: readonly Pick<LibraryStory, 'width' | 'height'>[];
}

/** The size the API gave of a picture, in pixels; undefined when it knows none. */
export function knownSize({ width, height }: CapturedLibrary['stories'][number]): Size | undefined {
  return width === null || height === null ? undefined : { width, height };
}

/**
 * What of a capture is in sight at once: a screen of its device. No capture of a library is lower than
 * that, and only a story that is taller than the screen is captured taller (ADR 0071), so the lowest one
 * is the screen. A build may have captured only taller ones: an iPhone is then known by its width, and
 * elsewhere one that is taller than any screen has a phone's.
 */
export function firstScreen(points: Size, { build, stories }: CapturedLibrary): Size {
  const { width, height } = points;
  const heights = stories
    .map(knownSize)
    .filter((pixels) => pixels !== undefined)
    .map((pixels) => pointSize(pixels, build))
    .filter((size) => size.width === width)
    .map((size) => size.height);
  const lowest = Math.min(height, ...heights, iPhoneHeight(width, build) ?? height);
  const isLonger = lowest > tallestScreen * width;
  return { width, height: isLonger ? Math.ceil(phoneScreen * width) : lowest };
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

/** What iOS keeps free above and below an app, in points. */
export interface SafeArea {
  readonly top: number;
  readonly bottom: number;
}

/**
 * What of a phone's screen a story does not get: a Storybook on the device draws between the status
 * bar and the home indicator, so its capture has both. Null for a screen that has neither, and for
 * one that is not an iPhone's.
 */
export function safeArea({ width, height }: Size): SafeArea | null {
  const phone = iPhones.find((one) => one.width === width && one.height === Math.round(height));
  return phone ? { top: phone.statusBar, bottom: 34 } : null;
}
