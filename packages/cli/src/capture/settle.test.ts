import {
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  maxIgnoredRegions,
  movingRegions,
  type IgnoredRegion,
  type StoryCaptureParameters,
} from '@targus/core';
import { describe, expect, it } from 'vitest';

import { compareWithCore } from './compare-images.ts';
import { sha256Hex } from './png.ts';
import { settle, type SettleInput } from './settle.ts';
import { encodeRgbaPng, type Rgba } from './solid-png.fake.ts';
import { defaultStoryDiff } from './story-diff.ts';

const white: Rgba = [255, 255, 255, 255];
const black: Rgba = [0, 0, 0, 255];

/** A white screen with one 4 pixel dot in the row `y`, or none. */
const screen = (y?: number): Uint8Array =>
  encodeRgbaPng(128, 256, (column, row) =>
    y !== undefined && column >= 32 && column < 36 && row >= y && row < y + 4 ? black : white,
  );

function setup(shots: readonly Uint8Array[], overrides: Partial<SettleInput> = {}): SettleInput {
  const driver = createFakeDeviceDriver();
  driver.queueScreenshots(...shots);
  return {
    driver,
    channel: createFakeStorybookChannel(),
    options: { settleMs: 300, stabilityGapMs: 150, maxAttempts: 2 },
    sleep: () => Promise.resolve(),
    hash: sha256Hex,
    compareImages: compareWithCore,
    movingRegions,
    ...overrides,
  };
}

const ignoring = (...regions: readonly IgnoredRegion[]): Partial<SettleInput> => ({
  channel: { ignoredRegions: () => Promise.resolve(regions) },
});

describe('settle', () => {
  it('is stable at once when only what is ignored moves', async () => {
    const marked = { x: 32, y: 0, width: 4, height: 20 };
    const settled = await settle(setup([screen(4), screen(12)], ignoring(marked)), undefined);

    expect(settled).toMatchObject({ stable: true, attempts: 1 });
    expect(settled.diff).toEqual({ ...defaultStoryDiff, ignoredRegions: [marked] });
  });

  it('adds what the system draws on a screen of that size', async () => {
    const bar = { x: 0, y: 120, width: 64, height: 4 };
    const systemRegions = ({ width, height }: { width: number; height: number }) =>
      width === 128 && height === 256 ? [bar] : [];
    const settled = await settle(setup([screen(120), screen()], { systemRegions }), undefined);

    expect(settled.stable).toBe(true);
    expect(settled.diff.ignoredRegions).toEqual([bar]);
  });

  it('compares the shots with the tolerance of the story and hands it on', async () => {
    const greyish = encodeRgbaPng(128, 256, () => [246, 246, 246, 255]);
    const parameters: StoryCaptureParameters = {
      delay: null,
      skip: false,
      diffThreshold: 0.01,
      diffIncludeAntiAliasing: true,
    };

    expect((await settle(setup([screen(), greyish]), undefined)).stable).toBe(true);
    const strict = await settle(setup([screen(), greyish, screen(), greyish]), parameters);
    expect(strict).toMatchObject({
      stable: false,
      diff: { threshold: 0.01, includeAntiAliasing: true },
    });
  });

  it('says where an unstable story moved, over every attempt', async () => {
    const settled = await settle(
      setup([screen(4), screen(100), screen(36), screen(40)]),
      undefined,
    );

    expect(settled).toMatchObject({ stable: false, attempts: 2, png: screen(36) });
    expect(settled.diff.movingRegions).toEqual([
      { x: 16, y: 0, width: 48, height: 64 },
      { x: 16, y: 80, width: 48, height: 48 },
    ]);
  });

  it('is an unstable story like any other when nothing says where it moved', async () => {
    const input = setup([4, 8, 4, 8].map(screen), { movingRegions: () => [] });
    const settled = await settle(input, undefined);

    expect(settled).toMatchObject({ stable: false, diff: defaultStoryDiff });
  });
});

describe('settle with too many ignored regions', () => {
  const dots = (count: number): IgnoredRegion[] =>
    Array.from({ length: count }, () => ({ x: 0, y: 0, width: 1, height: 1 }));

  it('fails the story, saying what to do', async () => {
    const input = setup([screen()], ignoring(...dots(maxIgnoredRegions + 1)));

    await expect(settle(input, undefined)).rejects.toThrow('mark a parent element instead');
  });

  it('leaves out where it moved rather than exceed what the server takes', async () => {
    const shots = [screen(4), screen(8), screen(4), screen(8)];
    const settled = await settle(setup(shots, ignoring(...dots(maxIgnoredRegions))), undefined);

    expect(settled.diff.movingRegions).toEqual([]);
  });
});
