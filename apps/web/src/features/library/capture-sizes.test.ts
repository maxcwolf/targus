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

  it('counts one screen of a story that was captured taller than that', () => {
    const phone = { width: 393, height: 852 };
    expect(bounds([phone, { width: 393, height: 4380 }])).toEqual({ width: 393, height: 865 });
  });
});

describe('firstScreen', () => {
  it('is what a phone shows of a story that is taller than it', () => {
    expect(firstScreen({ width: 393, height: 3532 })).toEqual({ width: 393, height: 865 });
  });

  it('is all of the screen of any device, however slim', () => {
    for (const size of [
      { width: 393, height: 852 },
      { width: 412, height: 915 },
      { width: 384, height: 896 },
      { width: 1180, height: 820 },
    ]) {
      expect(firstScreen(size)).toEqual(size);
    }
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
