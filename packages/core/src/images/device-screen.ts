import type { IgnoredRegion } from '../contracts/snapshot.ts';
import type { Size } from './padded-canvas.ts';

/**
 * iPad screens on which iOS draws a home indicator, in portrait pixels, and how wide it is there.
 * iPads with a home button have none and are not listed; nor is a size targus does not know. The
 * 12.9 inch iPad had a home button for two generations, whose screens cannot be told apart.
 */
const ipadIndicatorWidths: ReadonlyMap<string, number> = new Map([
  ['1488x2266', 546],
  ['1512x2316', 546],
  ['1640x2360', 546],
  ['1668x2388', 546],
  ['1668x2420', 546],
  ['2048x2732', 630],
  ['2064x2752', 630],
]);

/** Around the indicator, for its smoothed edges and for rounding, in pixels. */
const margin = 3;

interface Indicator {
  readonly width: number;
  /** How tall it is and how far its lower edge is from the bottom of the screen. */
  readonly height: number;
  readonly bottom: number;
}

/**
 * Whether it is the screen of an iPhone without a home button, whose status bar goes around a camera.
 * Each of them is more than twice as tall as it is wide, and no other iPhone and no iPad is.
 */
export const isTallPhone = ({ width, height }: Size): boolean => height > 2 * width;

/**
 * How tall the status bar of an iPhone without a home button is, by the height of its screen, both in
 * pixels: `safeAreaInsets.top` on simulators of iOS 26.2 and 27.2 for the phones since the iPhone 17,
 * and as Apple gives it for older ones. The tallest one counts where two share a height.
 */
const statusBarHeights: ReadonlyMap<number, number> = new Map([
  [1792, 96],
  [2436, 150],
  [2532, 141],
  [2556, 177],
  [2622, 186],
  [2688, 132],
  [2736, 204],
  [2778, 141],
  [2796, 177],
  [2868, 186],
]);

/**
 * How many rows at the top of a screenshot are the system's. A screen that is not listed gets a share
 * of its height: 7% for a tall phone, and 3% for an iPad or an iPhone with a home button.
 */
export function statusBarHeight(screen: Size): number {
  if (!isTallPhone(screen)) return Math.ceil(screen.height * 0.03);
  return statusBarHeights.get(screen.height) ?? Math.ceil(screen.height * 0.07);
}

/**
 * The indicator of a screen, measured on simulators of iOS 18.3 (ADR 0055). That of a tall iPhone is
 * 5 points tall, 8 from the bottom, and 0.357 of the width.
 */
function indicatorOf({ width, height }: Size): Indicator | null {
  if (isTallPhone({ width, height })) {
    const pixelsPerPoint = width < 1000 ? 2 : 3;
    const ofWidth = Math.ceil(width * 0.357);
    return { width: ofWidth, height: 5 * pixelsPerPoint, bottom: 8 * pixelsPerPoint };
  }
  const ipad = ipadIndicatorWidths.get(`${width}x${height}`);
  return ipad === undefined ? null : { width: ipad, height: 11, bottom: 15 };
}

/**
 * The home indicator of an iOS screenshot: the bar at the bottom that iOS draws over every app, in
 * a shade that depends on what was on screen before. It is never part of the story, so a diff
 * leaves it out (ADR 0055). Only the bar itself, since tab bars and sheets draw around it. Empty
 * for a device that has none, and for a screen that is not known to have one.
 */
export function homeIndicatorRegions(screen: Size): IgnoredRegion[] {
  const indicator = indicatorOf(screen);
  if (indicator === null) return [];
  const { width, height, bottom } = indicator;
  return [
    {
      x: Math.floor((screen.width - width) / 2) - margin,
      y: screen.height - bottom - height - margin,
      width: width + 2 * margin,
      height: height + 2 * margin,
    },
  ];
}

/** A screen this wide or wider, in density-independent pixels, is a tablet's. */
const tabletWidthDp = 600;

/** The handle as the Android source has it, in density-independent pixels; not measured (ADR 0072). */
const handleDp = { width: 108, height: 4, bottom: 10 } as const;

/**
 * The gesture handle of an Android screenshot of a phone held upright: the bar at the bottom whose
 * shade follows what is under it, as the home indicator's does. `density` is the screen's, in dots
 * per inch. Only for a device that is set to gestures: with three buttons there is no handle. Empty
 * for a tablet, which draws it elsewhere, and for a screen on its side.
 */
export function gestureHandleRegions(screen: Size, density: number): IgnoredRegion[] {
  const pixels = (dp: number): number => (dp * density) / 160;
  if (screen.width > screen.height || screen.width >= pixels(tabletWidthDp)) return [];
  const width = Math.ceil(pixels(handleDp.width));
  const top = Math.floor(screen.height - pixels(handleDp.bottom + handleDp.height));
  const bottom = Math.ceil(screen.height - pixels(handleDp.bottom));
  return [
    {
      x: Math.floor((screen.width - width) / 2) - margin,
      y: top - margin,
      width: width + 2 * margin,
      height: bottom - top + 2 * margin,
    },
  ];
}
