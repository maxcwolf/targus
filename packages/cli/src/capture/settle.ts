import {
  maxIgnoredRegions,
  type Clock,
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
  readonly channel: Pick<StorybookChannel, 'ignoredRegions' | 'isAnimating'>;
  readonly options: {
    readonly settleMs: number;
    readonly stabilityGapMs: number;
    readonly maxAttempts: number;
  };
  readonly clock: Clock;
  readonly sleep: (ms: number) => Promise<void>;
  readonly hash: (bytes: Uint8Array) => string;
  readonly compareImages: CompareImages;
  /**
   * The screenshots are a device's (ADR 0062). One can fail by itself, and is taken again; and an
   * animation cannot be stopped, so two equal ones may be chance and a third one has to agree.
   */
  readonly isDevice?: boolean;
  /** Stop before the next attempt once this is aborted. */
  readonly signal?: AbortSignal;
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

/** How long failed screenshots are tried again; each may take its whole timeout to fail. */
const maxFailingMs = 60_000;

/** The third screenshot's gap, against the second's: another point of an animation that loops. */
const thirdGapFactor = 1.5;

/** Whether a screenshot that failed is worth another attempt: a device's, for a while. */
function canTryAgain({ isDevice, clock }: SettleInput, started: Date): boolean {
  return isDevice === true && clock.now().getTime() - started.getTime() <= maxFailingMs;
}

/**
 * Wait the story's `delay`, or the run's settle time, then take screenshots `stabilityGapMs` apart
 * and keep the first if they match; otherwise retry with a doubled wait, up to `maxAttempts`, and
 * report it unstable, with the places it moved in (ADR 0055). A story that says it animates, but
 * looks the same in every attempt, has its spinner where nobody sees it, and is stable.
 */
export async function settle(
  input: SettleInput,
  parameters: StoryCaptureParameters | undefined,
): Promise<Settled> {
  const { options, sleep } = input;
  const started = input.clock.now();
  let settleMs = parameters?.delay ?? options.settleMs;
  const done: Attempt[] = [];
  let failure = new Error('no capture attempt ran');
  for (let attempt = 1; attempt <= Math.max(1, options.maxAttempts); attempt += 1) {
    input.signal?.throwIfAborted();
    await sleep(settleMs);
    settleMs *= 2;
    try {
      const shots = await takeShots(input, parameters);
      const { png, stable, diff } = shots;
      if (stable) return { png, stable, diff, attempts: attempt };
      done.push({ ...shots, attempts: attempt });
    } catch (error) {
      failure = error instanceof Error ? error : new Error(String(error));
      if (!canTryAgain(input, started)) throw failure;
    }
  }
  const last = done.at(-1);
  if (last === undefined) throw failure;
  return unsettled(input, last, done);
}

/** What no attempt found stable, going by the last one. */
function unsettled(input: SettleInput, last: Attempt, done: readonly Attempt[]): Settled {
  const { png, diff, attempts } = last;
  return neverMoved(input, done)
    ? { png, diff, attempts, stable: true }
    : { png, attempts, stable: false, diff: withMovement(input, last, done) };
}

/** Whether several attempts all found the story the same, and unstable only for what it said. */
function neverMoved(input: SettleInput, done: readonly Shots[]): boolean {
  const [first, ...others] = done;
  if (first === undefined || others.length === 0) return false;
  return (
    done.every(({ same }) => same) &&
    others.every(({ png, diff }) => isSame(input, first.png, png, diff))
  );
}

interface Shots extends Pick<Settled, 'png' | 'stable' | 'diff'> {
  readonly taken: readonly Uint8Array[];
  /** The screenshots are the same, whatever the story says of itself. */
  readonly same: boolean;
}

interface Attempt extends Shots {
  readonly attempts: number;
}

/** One attempt: screenshots until two differ, or until there are enough that agree. */
async function takeShots(
  input: SettleInput,
  parameters: StoryCaptureParameters | undefined,
): Promise<Shots> {
  const { driver, options, sleep } = input;
  const png = await driver.screenshot();
  await sleep(options.stabilityGapMs);
  const second = await driver.screenshot();
  const diff = await storyDiff(input, parameters, png);
  const taken = [png, second];
  let same = isSame(input, png, second, diff);
  if (!same || input.isDevice !== true) return { png, taken, same, stable: same, diff };
  await sleep(Math.round(options.stabilityGapMs * thirdGapFactor));
  const third = await driver.screenshot();
  taken.push(third);
  same = isSame(input, png, third, diff);
  const stable = same && (await input.channel.isAnimating?.()) !== true;
  return { png, taken, same, stable, diff };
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
 * screenshots: something that travels is somewhere else in the baseline than in the last two.
 */
function withMovement(input: SettleInput, { png, diff }: Shots, done: readonly Shots[]): StoryDiff {
  const others = done.flatMap(({ taken }) => taken).filter((shot) => shot !== png);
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
