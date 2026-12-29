import type { Platform } from '@targus/core/browser';
import { describe, expect, it } from 'vitest';

import { bounds, firstScreen, isTall, pointSize, safeArea } from './capture-sizes.ts';

const ios = { platform: 'ios', pixelRatio: 3 } as const;
const web = { platform: 'web', pixelRatio: 2 } as const;

describe('pointSize', () => {
  it('divides the pixels by the ratio they were captured at', () => {
    expect(pointSize({ width: 1179, height: 2556 }, ios)).toEqual({ width: 393, height: 852 });
    expect(pointSize({ width: 2400, height: 448 }, web)).toEqual({ width: 1200, height: 224 });
  });

  it('assumes a ratio for a build that recorded none', () => {
    const size = { width: 1200, height: 900 };
    expect(pointSize(size, { platform: 'ios', pixelRatio: null }).width).toBe(400);
    expect(pointSize(size, { platform: 'web', pixelRatio: null }).width).toBe(1200);
  });

  it('holds the place of a phone or of a page until the image has loaded', () => {
    expect(pointSize(undefined, ios)).toEqual({ width: 393, height: 852 });
    expect(pointSize(undefined, web)).toEqual({ width: 800, height: 450 });
  });
});

describe('bounds', () => {
  it('is as wide as the widest and as tall as the tallest', () => {
    const sizes = [
      { width: 393, height: 852 },
      { width: 820, height: 400 },
    ];
    expect(bounds(sizes)).toEqual({ width: 820, height: 852 });
  });
});

/** Captures that are so many pixels tall. */
const library = (platform: Platform, pixelRatio: number, width: number, heights: number[]) => ({
  build: { platform, pixelRatio },
  stories: heights.map((height) => ({ width, height })),
});

describe('firstScreen', () => {
  const alone = library('android', 3, 1179, []);

  it('is about what a phone shows of a story that is taller than any', () => {
    expect(firstScreen({ width: 393, height: 3532 }, alone)).toEqual({ width: 393, height: 865 });
  });

  it('is all of the screen of any device, however slim', () => {
    for (const size of [
      { width: 393, height: 852 },
      { width: 412, height: 915 },
      { width: 384, height: 896 },
      { width: 1180, height: 820 },
    ]) {
      expect(firstScreen(size, alone)).toEqual(size);
    }
  });
});

describe('firstScreen in a library', () => {
  const phone = library('ios', 3, 1179, [2619, 2556, 2595]);

  it.each([873, 865, 3532])('is the screen of its device for a story of %i points', (height) => {
    expect(firstScreen({ width: 393, height }, phone)).toEqual({ width: 393, height: 852 });
  });

  it('is that of an iPhone SE too, whose stories can be as tall as another phone', () => {
    const se = library('ios', 2, 750, [1650, 1334]);
    expect(firstScreen({ width: 375, height: 825 }, se)).toEqual({ width: 375, height: 667 });
  });

  it('is told from captures of the same screen only', () => {
    const wide = { width: 1180, height: 1400 };
    expect(firstScreen(wide, phone)).toEqual(wide);
  });

  // A build of a few stories: those it skipped have no size.
  it.each([
    ['iPhone 16', 3, 393, 852],
    ['iPhone 16 Pro Max', 3, 440, 956],
    ['iPhone 13 mini', 3, 375, 812],
    ['iPhone SE', 2, 375, 667],
  ])('is that of an %s when only taller stories were captured', (_, pixelRatio, width, height) => {
    const partial = {
      build: { platform: 'ios', pixelRatio } as const,
      stories: [{ width: null, height: null }],
    };
    for (const taller of [height + 13, 874, 3532]) {
      const story = { width, height: Math.max(taller, height) };
      expect(firstScreen(story, partial)).toEqual({ width, height });
    }
  });

  it('is not an iPhone’s for a phone of another make that is as wide', () => {
    const pixel = {
      ...library('android', 2.75, 1080, []),
      stories: [{ width: null, height: null }],
    };
    expect(firstScreen({ width: 393, height: 873 }, pixel).height).toBe(873);
  });
});

describe('isTall', () => {
  it('is a phone with round corners, either way up', () => {
    expect(isTall({ width: 393, height: 852 })).toBe(true);
    expect(isTall({ width: 852, height: 393 })).toBe(true);
    expect(isTall({ width: 375, height: 667 })).toBe(false);
    expect(isTall({ width: 820, height: 1180 })).toBe(false);
  });
});

describe('safeArea', () => {
  it('is what iOS keeps for its bars on an iPhone held upright, and nothing elsewhere', () => {
    expect(safeArea({ width: 393, height: 852 })).toEqual({ top: 59, bottom: 34 });
    expect(safeArea({ width: 852, height: 393 })).toBeNull();
    expect(safeArea({ width: 375, height: 667 })).toBeNull();
    expect(safeArea({ width: 820, height: 1180 })).toBeNull();
  });
});
