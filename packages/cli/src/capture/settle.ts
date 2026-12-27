import {
  maxIgnoredRegions,
  type Clipped,
  type Clock,
  type DeviceDriver,
  type IgnoredRegion,
  type StorybookChannel,
  type StoryCaptureParameters,
} from '@targus/core';

import { AppHungError } from './app-hung-error.ts';
import type { CompareImages } from './compare-images.ts';
import { readPngSize, type PngSize } from './png.ts';
import { defaultStoryDiff, diffOptions, type StoryDiff } from './story-diff.ts';

/** What the images of an attempt turned out to be. */
export interface PictureFacts {
  readonly clipped: Clipped | null;
  /** Set for an image taller than the screen: its height, and the screenshots it is made of. */
  readonly tall?: { readonly points: number; readonly shots: number };
  /** Why it is not known whether there is more of the story, or why that is not in the image. */
  readonly notMeasured?: string;
}

/** What one attempt photographs: the screen, or the whole of a taller story (ADR 0071). */
export interface Picture {
  readonly screenshot: () => Promise<Uint8Array>;
  /** How many images have to agree. */
  readonly passes: 2 | 3;
  /** The size of the screen, when the image is taller. */
  readonly screen?: PngSize;
  /** Asked once the images are taken: whether they show the story as it is. */
  readonly isSound?: () => Promise<boolean>;
  /** Asked once the images are taken. */
  readonly seen: () => PictureFacts | Promise<PictureFacts>;
}

/** What settling a selected story needs: `CaptureStoriesInput` has all of it. */
export interface SettleInput {
  readonly driver: Pick<DeviceDriver, 'screenshot'>;
  readonly channel: Pick<StorybookChannel, 'ignoredRegions' | 'isAnimating' | 'clipped'>;
  /** Get what the next attempt photographs ready; without it, that is what the driver sees. */
  readonly prepare?: (() => Promise<Picture>) | undefined;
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

interface Settled extends PictureFacts {
  readonly png: Uint8Array;
  readonly attempts: number;
  readonly stable: boolean;
  readonly diff: StoryDiff;
  /** The size of the screen, when the image is taller. */
  readonly screen?: PngSize | undefined;
}

/** How long failed screenshots are tried again; each may take its whole timeout to fail. */
const maxFailingMs = 60_000;

/** The third screenshot's gap, against the second's: another point of an animation that loops. */
const thirdGapFactor = 1.5;

/** Whether an attempt that failed is worth another: a device's, for a while, unless its app hangs. */
function canTryAgain({ isDevice, clock }: SettleInput, started: Date, failure: Error): boolean {
  if (isDevice !== true || failure instanceof AppHungError) return false;
  return clock.now().getTime() - started.getTime() <= maxFailingMs;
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
      const settled = { ...shots.settled, attempts: attempt };
      if (settled.stable) return settled;
      done.push({ ...shots, settled });
    } catch (error) {
      failure = error instanceof Error ? error : new Error(String(error));
      if (!canTryAgain(input, started, failure)) throw failure;
    }
  }
  const last = done.at(-1);
  if (last === undefined) throw failure;
  return unsettled(input, last, done);
}

/** What no attempt found stable, going by the last one. */
function unsettled(input: SettleInput, last: Attempt, done: readonly Attempt[]): Settled {
  return neverMoved(input, done)
    ? { ...last.settled, stable: true }
    : { ...last.settled, diff: withMovement(input, last, done) };
}

/** Whether several attempts all found the story the same, and unstable only for what it said. */
function neverMoved(input: SettleInput, done: readonly Shots[]): boolean {
  const [first, ...others] = done;
  if (first === undefined || others.length === 0) return false;
  return (
    done.every(({ same }) => same) &&
    others.every(({ settled }) => isSame(input, first.settled.png, settled.png, settled.diff))
  );
}

interface Shots {
  readonly settled: Omit<Settled, 'attempts'>;
  readonly taken: readonly Uint8Array[];
  /** Whatever is in the images was on the screen, or fits together (`Picture.isSound`). */
  readonly isTrue: boolean;
  /** They are also the same, whatever the story says of itself. */
  readonly same: boolean;
}

interface Attempt extends Shots {
  readonly settled: Settled;
}

/** What the driver sees, for a capture that prepares nothing. */
function plainPicture({ driver, channel, isDevice }: SettleInput): Picture {
  return {
    screenshot: () => driver.screenshot(),
    passes: isDevice === true ? 3 : 2,
    seen: async () => ({ clipped: (await channel.clipped?.()) ?? null }),
  };
}

/** Take images of the picture until one differs from the first, or enough of them agree. */
async function takeImages(
  input: SettleInput,
  picture: Picture,
  parameters: StoryCaptureParameters | undefined,
): Promise<{ png: Uint8Array; taken: Uint8Array[]; diff: StoryDiff; agree: boolean }> {
  const { options, sleep } = input;
  const png = await picture.screenshot();
  const diff = await storyDiff(input, parameters, readPngSize(png), picture.screen);
  const taken = [png];
  let agree = true;
  while (agree && taken.length < picture.passes) {
    await sleep(Math.round(options.stabilityGapMs * (taken.length === 1 ? 1 : thirdGapFactor)));
    const next = await picture.screenshot();
    taken.push(next);
    agree = isSame(input, png, next, diff);
  }
  return { png, taken, diff, agree };
}

/** One attempt, and what the story and the picture say of it. */
async function takeShots(
  input: SettleInput,
  parameters: StoryCaptureParameters | undefined,
): Promise<Shots> {
  const picture = (await input.prepare?.()) ?? plainPicture(input);
  const { png, taken, diff, agree } = await takeImages(input, picture, parameters);
  const sound = (await picture.isSound?.()) ?? true;
  const same = agree && sound;
  const isAnimating = async () =>
    input.isDevice === true && (await input.channel.isAnimating?.()) === true;
  const stable = same && !(await isAnimating());
  const { screen } = picture;
  const isTrue = sound || screen === undefined;
  return { taken, isTrue, same, settled: { png, stable, diff, screen, ...(await picture.seen()) } };
}

/** What the system draws over the lower end of an image: that of the screen it ends with. */
function systemRegionsOf(
  { systemRegions }: SettleInput,
  image: PngSize,
  screen: PngSize,
): IgnoredRegion[] {
  const regions = systemRegions?.(screen) ?? [];
  return regions.map((region) => ({ ...region, y: region.y + image.height - screen.height }));
}

/** How the story on screen is diffed: its parameters, and what is ignored in an image like this. */
async function storyDiff(
  input: SettleInput,
  parameters: StoryCaptureParameters | undefined,
  image: PngSize,
  screen: PngSize = image,
): Promise<StoryDiff> {
  const marked = (await input.channel.ignoredRegions?.()) ?? [];
  const ignoredRegions = [...marked, ...systemRegionsOf(input, image, screen)];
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
 * screenshots: something that travels is somewhere else in the baseline than in the last two. None
 * for a joined image whose parts do not fit: nothing in it may be compared.
 */
function withMovement(input: SettleInput, last: Shots, done: readonly Shots[]): StoryDiff {
  const { png, diff } = last.settled;
  if (!last.isTrue) return diff;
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
