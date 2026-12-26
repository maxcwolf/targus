import {
  maxIgnoredRegions,
  type DeviceDriver,
  type IgnoredRegion,
  type StorybookChannel,
  type StoryCaptureParameters,
} from '@targus/core';

import type { CompareImages } from './compare-images.ts';
import { readPngSize, type PngSize } from './png.ts';
import { defaultStoryDiff, diffOptions, type StoryDiff } from './story-diff.ts';

/** What settling a selected story needs: `CaptureStoriesInput` has all of it. */
export interface SettleInput {
  readonly driver: Pick<DeviceDriver, 'screenshot'>;
  readonly channel: Pick<StorybookChannel, 'ignoredRegions'>;
  readonly options: {
    readonly settleMs: number;
    readonly stabilityGapMs: number;
    readonly maxAttempts: number;
  };
  readonly sleep: (ms: number) => Promise<void>;
  readonly hash: (bytes: Uint8Array) => string;
  readonly compareImages: CompareImages;
  /** What the system draws over the app on a screen of this size, such as the home indicator. */
  readonly systemRegions?: (screen: PngSize) => readonly IgnoredRegion[];
  /** Where a story moved between screenshots: core's `movingRegions`. */
  readonly movingRegions?: (
    kept: Uint8Array,
    others: readonly Uint8Array[],
    ignored: readonly IgnoredRegion[],
  ) => readonly IgnoredRegion[];
}

interface Settled {
  readonly png: Uint8Array;
  readonly attempts: number;
  readonly stable: boolean;
  readonly diff: StoryDiff;
}

/**
 * Wait the story's `delay`, or the run's settle time, then take two screenshots `stabilityGapMs`
 * apart and keep the first if they match; otherwise retry with a doubled wait, up to `maxAttempts`,
 * and report it unstable, with the places it moved in (ADR 0055).
 */
export async function settle(
  input: SettleInput,
  parameters: StoryCaptureParameters | undefined,
): Promise<Settled> {
  const { driver, options, sleep } = input;
  let settleMs = parameters?.delay ?? options.settleMs;
  const shots: Uint8Array[] = [];
  let last: Settled | undefined;
  for (let attempt = 1; attempt <= Math.max(1, options.maxAttempts); attempt += 1) {
    await sleep(settleMs);
    const first = await driver.screenshot();
    await sleep(options.stabilityGapMs);
    const second = await driver.screenshot();
    const diff = await storyDiff(input, parameters, first);
    last = { png: first, attempts: attempt, stable: isSame(input, first, second, diff), diff };
    if (last.stable) return last;
    shots.push(first, second);
    settleMs *= 2;
  }
  if (last === undefined) throw new Error('no capture attempt ran');
  return { ...last, diff: withMovement(input, last, shots) };
}

/** How the story on screen is diffed: its parameters, and what is ignored on a screen like `png`. */
async function storyDiff(
  { channel, systemRegions }: SettleInput,
  parameters: StoryCaptureParameters | undefined,
  png: Uint8Array,
): Promise<StoryDiff> {
  const marked = (await channel.ignoredRegions?.()) ?? [];
  const ignoredRegions = [...marked, ...(systemRegions?.(readPngSize(png)) ?? [])];
  if (ignoredRegions.length > maxIgnoredRegions) {
    throw new Error(
      `the story ignores ${marked.length} regions, more than targus takes ` +
        `(${maxIgnoredRegions}): mark a parent element instead`,
    );
  }
  return {
    threshold: parameters?.diffThreshold ?? defaultStoryDiff.threshold,
    includeAntiAliasing:
      parameters?.diffIncludeAntiAliasing ?? defaultStoryDiff.includeAntiAliasing,
    ignoredRegions,
    movingRegions: [],
  };
}

/**
 * The diff of a story that never settled, with every place it moved in between any two of the
 * `shots`: something that travels is somewhere else in the baseline than in the last two.
 */
function withMovement(
  input: SettleInput,
  { png, diff }: Settled,
  shots: readonly Uint8Array[],
): StoryDiff {
  const others = shots.filter((shot) => shot !== png);
  const moving = input.movingRegions?.(png, others, diff.ignoredRegions) ?? [];
  const tooMany = diff.ignoredRegions.length + moving.length > maxIgnoredRegions;
  return { ...diff, movingRegions: tooMany ? [] : [...moving] };
}

/** Equal bytes are equal images; only differing bytes pay for a pixel comparison. */
function isSame(
  input: SettleInput,
  first: Uint8Array,
  second: Uint8Array,
  diff: StoryDiff,
): boolean {
  if (input.hash(first) === input.hash(second)) return true;
  const { diffPixels, sizeChanged } = input.compareImages(first, second, diffOptions(diff));
  return diffPixels === 0 && !sizeChanged;
}
