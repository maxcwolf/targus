import {
  createFakeClock,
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
    clock: createFakeClock(),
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

/** A device whose screenshots are `shots`; an error stands for one that fails. */
function onDevice(shots: readonly (Uint8Array | Error)[], overrides: Partial<SettleInput> = {}) {
  const queue = [...shots];
  let taken = 0;
  const driver = {
    screenshot: () => {
      taken += 1;
      const shot = queue.shift() ?? screen();
      return shot instanceof Error ? Promise.reject(shot) : Promise.resolve(shot);
    },
  };
  return { input: setup([], { driver, isDevice: true, ...overrides }), taken: () => taken };
}

describe('settle on a device, when the story says that it animates', () => {
  const channel = { isAnimating: () => Promise.resolve(true) };

  it('is unstable when the story animates, however equal the screenshots of an attempt', async () => {
    const shots = [4, 4, 4, 8, 8, 8].map(screen);
    const { input, taken } = onDevice(shots, { channel });

    expect(await settle(input, undefined)).toMatchObject({ stable: false, attempts: 2 });
    expect(taken()).toBe(6);
  });

  it('is unstable when it animates and there is no second attempt to tell', async () => {
    const options = { settleMs: 300, stabilityGapMs: 150, maxAttempts: 1 };
    const { input } = onDevice([], { channel, options });

    expect(await settle(input, undefined)).toMatchObject({ stable: false, attempts: 1 });
  });

  it('is stable when no attempt shows a spinner, which is then out of sight', async () => {
    const { input } = onDevice([], { channel });

    expect(await settle(input, undefined)).toMatchObject({ stable: true, attempts: 2 });
  });
});

describe('settle on a device', () => {
  it('wants a third screenshot to agree, after another gap', async () => {
    const gaps: number[] = [];
    const sleep = (ms: number) => Promise.resolve(void gaps.push(ms));
    const { input } = onDevice([screen(4), screen(4), screen(8)], { sleep });

    const settled = await settle(input, undefined);

    expect(settled).toMatchObject({ stable: true, attempts: 2, png: screen() });
    expect(gaps).toEqual([300, 150, 225, 600, 150, 225]);
  });

  it('takes a failed screenshot again, and the story is as stable as any', async () => {
    const { input } = onDevice([screen(4), new Error('Timeout waiting for screen surfaces')]);

    expect(await settle(input, undefined)).toMatchObject({ stable: true, attempts: 2 });
  });

  it('fails when every attempt fails, or when failing has taken too long', async () => {
    const failing = [new Error('one'), new Error('two')];
    await expect(settle(onDevice(failing).input, undefined)).rejects.toThrow('two');

    const clock = createFakeClock();
    const sleep = () => {
      clock.advance(61_000);
      return Promise.resolve();
    };
    const { input, taken } = onDevice(failing, { clock, sleep });
    await expect(settle(input, undefined)).rejects.toThrow('one');
    expect(taken()).toBe(1);
  });

  it('does not take one again where a story can be the reason, on the web', async () => {
    const { input, taken } = onDevice([new Error('late error')], { isDevice: false });

    await expect(settle(input, undefined)).rejects.toThrow('late error');
    expect(taken()).toBe(1);
  });

  it('stops before the next attempt when the capture was stopped', async () => {
    const stop = new AbortController();
    const { input, taken } = onDevice([new Error('killed')], { signal: stop.signal });
    stop.abort(new Error('stopped'));

    await expect(settle(input, undefined)).rejects.toThrow('stopped');
    expect(taken()).toBe(0);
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
