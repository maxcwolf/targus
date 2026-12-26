import {
  type CaptureMode,
  type Clock,
  type DeviceDriver,
  type StoryCaptureParameters,
  type StoryIndexEntry,
  type StorybookChannel,
} from '@targus/core';

import { AppHungError } from './app-hung-error.ts';
import type { CompareImages } from './compare-images.ts';
import {
  defaultSettings,
  DeviceSwitch,
  extraSettings,
  variantName,
  type DeviceRunSettings,
} from './device-variants.ts';
import { readPngSize } from './png.ts';
import type { StorySelection } from './select-stories.ts';
import { settle, type SettleInput } from './settle.ts';
import type { StoryDiff } from './story-diff.ts';
import { defaultVariant } from './variant.ts';

export interface CaptureOptions extends StorySelection {
  /** Wait after `storyRendered` before the first screenshot; doubled on each retry. */
  readonly settleMs: number;
  /** Gap between the first two screenshots of the stability check. */
  readonly stabilityGapMs: number;
  readonly renderTimeoutMs: number;
  readonly maxAttempts: number;
}

export interface CaptureResult {
  readonly id: string;
  /** `default`, or the mode and device settings the story was captured in (`variantName`). */
  readonly variant: string;
  readonly title: string;
  readonly name: string;
  /** The first screenshot of the last attempt, or `null` when the story errored. */
  readonly png: Uint8Array | null;
  readonly hash: string | null;
  readonly width: number;
  readonly height: number;
  /** `setCurrentStory` until `storyRendered` (or the error). */
  readonly renderMs: number;
  /** `setCurrentStory` until the capture was done, settle and retries included. */
  readonly captureMs: number;
  readonly attempts: number;
  /** The screenshots of the last attempt were the same, and nothing animates; else `unstable`. */
  readonly stable: boolean;
  /** Single-colour capture; `null` when no `isBlank` check was supplied. */
  readonly blank: boolean | null;
  readonly error: string | null;
  /** How to diff the capture (ADR 0055); absent for an error, and in an older capture. */
  readonly diff?: StoryDiff | undefined;
}

/** A device, whose own settings a story can be captured in. */
export interface CaptureDevice extends DeviceRunSettings {
  readonly driver: Pick<DeviceDriver, 'setAppearance' | 'setContentSize'>;
  /** Start the app anew, for `StorybookChannel.relaunch`. */
  readonly launch: () => Promise<void>;
}

/** What capturing one story needs. */
export interface CaptureStoryInput extends Pick<
  SettleInput,
  'movingRegions' | 'systemRegions' | 'signal'
> {
  readonly channel: StorybookChannel;
  readonly driver: Pick<DeviceDriver, 'screenshot'>;
  /** Set for a device (ADR 0042, ADR 0062); a web page has no such settings (ADR 0037). */
  readonly device?: CaptureDevice;
  readonly options: CaptureOptions;
  readonly clock: Clock;
  readonly sleep: (ms: number) => Promise<void>;
  readonly hash: (bytes: Uint8Array) => string;
  readonly compareImages: CompareImages;
  readonly isBlank?: (png: Uint8Array) => boolean;
}

/** How often a story is photographed before giving up on an app that keeps replacing it. */
const maxShots = 3;

/** What an error result says for a story that threw an error with an empty message. */
export const noErrorMessage = 'the story threw an error with no message';

/**
 * A story's error as the server takes it: never empty, since one empty message would get the
 * whole results body refused. A story may throw `new Error()`, and an older decorator reports
 * its empty message as it is.
 */
export function storyErrorMessage(message: string): string {
  return message.trim() === '' ? noErrorMessage : message;
}

/** The modes to capture a story in, or `null` for one default capture. */
function modesOf(
  input: CaptureStoryInput,
  parameters: StoryCaptureParameters | undefined,
): readonly CaptureMode[] | null {
  return input.channel.supportsModes === true ? (parameters?.modes ?? null) : null;
}

/**
 * Capture the story on screen once more in each of its extra settings: change the device, let the
 * app follow, and screenshot, with no new selection. The device is put back afterwards, whatever
 * happened, and the app is given the settle time to follow.
 */
async function captureSettings(
  input: CaptureStoryInput,
  device: CaptureDevice,
  { story, mode }: Pick<Selecting, 'story' | 'mode'>,
  parameters: StoryCaptureParameters | undefined,
): Promise<CaptureResult[]> {
  const extras = extraSettings(parameters, device);
  if (extras.length === 0) return [];
  const change = new DeviceSwitch(device.driver, defaultSettings(device));
  const results: CaptureResult[] = [];
  try {
    for (const settings of extras) {
      const variant = variantName(mode?.name ?? null, settings, device);
      const at: Selecting = { ...selecting(input, story, mode), variant };
      try {
        await change.to(settings);
        results.push(await shootStory(input, at, parameters, 0));
      } catch (error) {
        results.push(failedCapture(input, at, error, 0));
      }
    }
  } finally {
    await change.to(defaultSettings(device));
    await input.sleep(input.options.settleMs);
  }
  return results;
}

/** A capture that worked, then one for each of the story's extra settings on a device. */
async function withSettings(
  input: CaptureStoryInput,
  at: Pick<Selecting, 'story' | 'mode'>,
  { result, parameters }: Captured,
): Promise<CaptureResult[]> {
  if (input.device === undefined || result.error !== null) return [result];
  return [result, ...(await captureSettings(input, input.device, at, parameters))];
}

/** Two variants with one name would be saved as one snapshot: that name fails instead. */
function failRepeated(results: readonly CaptureResult[]): CaptureResult[] {
  const names = results.map((result) => result.variant);
  return results
    .filter((result, at) => names.indexOf(result.variant) === at)
    .map((result) => {
      if (names.lastIndexOf(result.variant) === names.indexOf(result.variant)) return result;
      const error = `two variants of this story are named ${result.variant}: rename a mode`;
      return { ...emptyResult(result), variant: result.variant, error };
    });
}

/**
 * Capture one story, or `skipped` when its `parameters.targus.skip` is set. Its
 * `parameters.targus.delay` replaces `settleMs` as the wait before the first screenshot. A story
 * with modes, on a channel that supports them, is captured once per mode, each its own variant;
 * any other once as `default`. On a device, the appearances and text sizes it asks for are added
 * to each of those.
 */
export async function captureStory(
  input: CaptureStoryInput,
  story: StoryIndexEntry,
): Promise<CaptureResult[] | 'skipped'> {
  const first = await captureSelection(input, story, null);
  if (first === 'skipped') return 'skipped';
  const modes = modesOf(input, first.parameters);
  if (modes === null) return withSettings(input, { story, mode: null }, first);
  if (modes.length === 0) return 'skipped';
  const results: CaptureResult[] = [];
  for (const mode of modes) {
    const captured = await captureSelection(input, story, mode);
    if (captured === 'skipped') continue;
    results.push(...(await withSettings(input, { story, mode }, captured)));
  }
  return failRepeated(results);
}

interface Captured {
  readonly result: CaptureResult;
  readonly parameters?: StoryCaptureParameters;
}

/** Where one selection started, and the variant it captures. */
interface Selecting {
  readonly story: StoryIndexEntry;
  readonly mode: CaptureMode | null;
  readonly variant: string;
  readonly started: Date;
}

/** The result of a capture that failed; an app that hangs fails the whole run instead. */
function failedCapture(
  input: CaptureStoryInput,
  at: Selecting,
  error: unknown,
  renderMs: number,
): CaptureResult {
  if (error instanceof AppHungError) throw error;
  return {
    ...emptyResult(at.story),
    variant: at.variant,
    renderMs,
    captureMs: elapsedMs(input.clock, at.started),
    error: errorMessage(error),
  };
}

/** Select without a mode argument when there is none, as channels before modes expect. */
const select = ({ channel, options }: CaptureStoryInput, id: string, mode: CaptureMode | null) =>
  mode === null
    ? channel.selectStory(id, options.renderTimeoutMs)
    : channel.selectStory(id, options.renderTimeoutMs, mode);

/** Settle the selected story and screenshot it. */
async function shoot(
  input: CaptureStoryInput,
  at: Selecting,
  parameters: StoryCaptureParameters | undefined,
  renderMs: number,
): Promise<CaptureResult> {
  const settled = await settle({ ...input, isDevice: input.device !== undefined }, parameters);
  return {
    ...emptyResult(at.story),
    variant: at.variant,
    ...settled,
    ...readPngSize(settled.png),
    hash: input.hash(settled.png),
    blank: input.isBlank ? input.isBlank(settled.png) : null,
    renderMs,
    captureMs: elapsedMs(input.clock, at.started),
  };
}

/**
 * `shoot`, then ask the app what it shows (ADR 0057): a story may throw after it has rendered, and
 * the app may switch to another one by itself. An image of another story is thrown away and the
 * story selected again.
 */
async function shootStory(
  input: CaptureStoryInput,
  at: Selecting,
  parameters: StoryCaptureParameters | undefined,
  renderMs: number,
): Promise<CaptureResult> {
  for (let shots = 1; ; shots += 1) {
    const result = await shoot(input, at, parameters, renderMs);
    const shown = input.channel.shownStory?.(at.story.id) ?? { kind: 'shown' };
    if (shown.kind === 'shown') return result;
    if (shown.kind === 'error') throw new Error(storyErrorMessage(shown.message));
    if (shots === maxShots) {
      throw new Error(`the app keeps showing ${shown.by} in place of this story`);
    }
    const selection = await select(input, at.story.id, at.mode);
    if (selection.kind === 'error') throw new Error(storyErrorMessage(selection.message));
  }
}

function selecting(
  input: CaptureStoryInput,
  story: StoryIndexEntry,
  mode: CaptureMode | null,
): Selecting {
  return { story, mode, variant: mode?.name ?? defaultVariant, started: input.clock.now() };
}

/**
 * A native dialog that an earlier selection opened lies over the next story, and nothing but a new
 * launch closes it (ADR 0062).
 */
async function closeDialog({ channel, device }: CaptureStoryInput): Promise<void> {
  if (device === undefined || channel.dialogOpened !== true) return;
  await channel.relaunch?.(device.launch);
}

/** Select the story (in `mode`, if any), then settle and screenshot it. */
async function captureSelection(
  input: CaptureStoryInput,
  story: StoryIndexEntry,
  mode: CaptureMode | null,
): Promise<Captured | 'skipped'> {
  await closeDialog(input);
  const at = selecting(input, story, mode);
  let renderMs: number | null = null;
  try {
    const selection = await select(input, story.id, mode);
    renderMs = elapsedMs(input.clock, at.started);
    if (selection.kind === 'error') {
      return { result: failedCapture(input, at, selection.message, renderMs) };
    }
    const { parameters } = selection;
    if (parameters?.skip === true) return 'skipped';
    const withParameters = parameters ? { parameters } : {};
    // The default selection only reads the modes; each mode is then captured on its own.
    if (mode === null && modesOf(input, parameters) !== null) {
      return { result: emptyResult(story), ...withParameters };
    }
    return { result: await shootStory(input, at, parameters, renderMs), ...withParameters };
  } catch (error) {
    const ms = renderMs ?? elapsedMs(input.clock, at.started);
    return { result: failedCapture(input, at, error, ms) };
  }
}

export function emptyResult(story: StoryIndexEntry): CaptureResult {
  return {
    id: story.id,
    variant: defaultVariant,
    title: story.title,
    name: story.name,
    png: null,
    hash: null,
    width: 0,
    height: 0,
    renderMs: 0,
    captureMs: 0,
    attempts: 0,
    stable: false,
    blank: null,
    error: null,
  };
}

export function elapsedMs(clock: Clock, since: Date): number {
  return clock.now().getTime() - since.getTime();
}

function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return storyErrorMessage(String(error));
  return error.message.trim() === '' ? `${error.name} thrown with no message` : error.message;
}
