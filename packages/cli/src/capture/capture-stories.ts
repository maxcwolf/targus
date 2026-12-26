import {
  defaultContentSize,
  type CaptureMode,
  type Clock,
  type DeviceDriver,
  type StoryCaptureParameters,
  type StoryIndexEntry,
  type StorybookChannel,
} from '@targus/core';

import { AppHungError } from './app-hung-error.ts';
import type { CompareImages } from './compare-images.ts';
import { readPngSize } from './png.ts';
import { settle, type SettleInput } from './settle.ts';
import type { StoryDiff } from './story-diff.ts';
import { defaultVariant } from './variant.ts';

export interface CaptureOptions {
  /** Wait after `storyRendered` before the first screenshot; doubled on each retry. */
  readonly settleMs: number;
  /** Gap between the two screenshots of the stability check. */
  readonly stabilityGapMs: number;
  readonly renderTimeoutMs: number;
  readonly maxAttempts: number;
  /** Keep only stories whose id or title contains this text. */
  readonly filter?: string;
  /** Capture at most this many stories (after `filter`). */
  readonly limit?: number;
}

export interface CaptureResult {
  readonly id: string;
  /** `default`, or the name of the mode the story was captured in (web-plan.md step W5). */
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
  /** Two captures `stabilityGapMs` apart were identical. `false` means `unstable`. */
  readonly stable: boolean;
  /** Single-colour capture; `null` when no `isBlank` check was supplied. */
  readonly blank: boolean | null;
  readonly error: string | null;
  /** How to diff the capture (ADR 0055); absent for an error, and in an older capture. */
  readonly diff?: StoryDiff | undefined;
}

export interface CaptureReport {
  readonly stories: readonly CaptureResult[];
  /** Ids of stories left out by `parameters.targus.skip`: not captured and not errors. */
  readonly skipped: readonly string[];
  readonly startedAt: string;
  readonly durationMs: number;
}

export interface CaptureProgress {
  readonly index: number;
  readonly total: number;
  /** For a skipped story, an empty result with `skipped` true. */
  readonly result: CaptureResult;
  readonly skipped: boolean;
}

export interface CaptureStoriesInput extends Pick<SettleInput, 'movingRegions' | 'systemRegions'> {
  readonly channel: StorybookChannel;
  /**
   * Takes the screenshots (ADR 0037). A driver that can also set the content size, a device's,
   * gets a story's `contentSizes` captured (ADR 0042); a web page has no such setting.
   */
  readonly driver: Pick<DeviceDriver, 'screenshot'> & Partial<Pick<DeviceDriver, 'setContentSize'>>;
  /** Stories to capture; defaults to the index the app reports. */
  readonly stories?: readonly StoryIndexEntry[];
  readonly options: CaptureOptions;
  readonly clock: Clock;
  readonly sleep: (ms: number) => Promise<void>;
  readonly hash: (bytes: Uint8Array) => string;
  readonly compareImages: CompareImages;
  readonly isBlank?: (png: Uint8Array) => boolean;
  readonly onProgress?: (progress: CaptureProgress) => void;
  /** Stop after the story in flight, without reporting it, once this is aborted (ADR 0021). */
  readonly signal?: AbortSignal;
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

/** Keep the stories matching `filter`, then the first `limit` of them. */
export function selectStories(
  stories: readonly StoryIndexEntry[],
  { filter, limit }: Pick<CaptureOptions, 'filter' | 'limit'>,
): readonly StoryIndexEntry[] {
  const matching =
    filter === undefined
      ? stories
      : stories.filter((story) => story.id.includes(filter) || story.title.includes(filter));
  return limit === undefined ? matching : matching.slice(0, limit);
}

/**
 * The capture loop proven by the capture spike (docs/capture-spike.md): select each story, wait for
 * the app to commit it, settle, take two screenshots `stabilityGapMs` apart and keep the first
 * if they match. On a mismatch retry with a doubled settle up to `maxAttempts`, then mark the story
 * unstable. Channel errors and timeouts are recorded per story and never thrown; only an aborted
 * `signal` or an app that hangs ends the loop early.
 */
export async function captureStories(input: CaptureStoriesInput): Promise<CaptureReport> {
  const { channel, clock, options } = input;
  const startedAt = clock.now();
  const stories = selectStories(input.stories ?? (await channel.getIndex()), options);
  const results: CaptureResult[] = [];
  const skipped: string[] = [];
  for (const [index, story] of stories.entries()) {
    const outcome = await captureStory(input, story);
    input.signal?.throwIfAborted();
    if (outcome === 'skipped') {
      skipped.push(story.id);
      input.onProgress?.({
        index,
        total: stories.length,
        result: emptyResult(story),
        skipped: true,
      });
      continue;
    }
    results.push(...outcome);
    for (const result of outcome) {
      input.onProgress?.({ index, total: stories.length, result, skipped: false });
    }
  }
  return {
    stories: results,
    skipped,
    startedAt: startedAt.toISOString(),
    durationMs: elapsedMs(clock, startedAt),
  };
}

/** The modes to capture a story in, or `null` for one default capture. */
function modesOf(
  input: CaptureStoriesInput,
  parameters: StoryCaptureParameters | undefined,
): readonly CaptureMode[] | null {
  return input.channel.supportsModes === true ? (parameters?.modes ?? null) : null;
}

type SetContentSize = DeviceDriver['setContentSize'];

/**
 * Capture the story on screen once per content size: set the size on the device, let the app
 * lay out again, and screenshot, with no new selection. Each is the variant named after its
 * size. The size is put back to the default afterwards, whatever happened, and the app is given
 * the settle time to follow.
 */
async function captureContentSizes(
  input: CaptureStoriesInput,
  story: StoryIndexEntry,
  parameters: StoryCaptureParameters,
  setContentSize: SetContentSize,
): Promise<CaptureResult[]> {
  const results: CaptureResult[] = [];
  try {
    for (const size of parameters.contentSizes ?? []) {
      const at: Selecting = { ...selecting(input, story, null), variant: size };
      try {
        await setContentSize(size);
        results.push(await shootStory(input, at, parameters, 0));
      } catch (error) {
        results.push(failedCapture(input, at, error, 0));
      }
    }
  } finally {
    await setContentSize(defaultContentSize);
    await input.sleep(input.options.settleMs);
  }
  return results;
}

/** The default capture, then one per content size when the driver can set it (ADR 0042). */
async function captureOnDevice(
  input: CaptureStoriesInput,
  story: StoryIndexEntry,
  first: Captured,
): Promise<CaptureResult[]> {
  const setContentSize = input.driver.setContentSize?.bind(input.driver);
  const { parameters, result } = first;
  const sizes = parameters?.contentSizes ?? [];
  if (setContentSize === undefined || parameters === undefined || sizes.length === 0) {
    return [result];
  }
  if (result.error !== null) return [result];
  return [result, ...(await captureContentSizes(input, story, parameters, setContentSize))];
}

/**
 * Capture one story, or `skipped` when its `parameters.targus.skip` is set. Its
 * `parameters.targus.delay` replaces `settleMs` as the wait before the first screenshot. A story
 * with modes, on a channel that supports them, is captured once per mode, each its own variant.
 * On a device it is captured once as `default`, then once per size in its `contentSizes`.
 */
async function captureStory(
  input: CaptureStoriesInput,
  story: StoryIndexEntry,
): Promise<CaptureResult[] | 'skipped'> {
  const first = await captureSelection(input, story, null);
  if (first === 'skipped') return 'skipped';
  const modes = modesOf(input, first.parameters);
  if (modes === null) return captureOnDevice(input, story, first);
  if (modes.length === 0) return 'skipped';
  const results: CaptureResult[] = [];
  for (const mode of modes) {
    const captured = await captureSelection(input, story, mode);
    if (captured !== 'skipped') results.push(captured.result);
  }
  return results;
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
  input: CaptureStoriesInput,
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
const select = ({ channel, options }: CaptureStoriesInput, id: string, mode: CaptureMode | null) =>
  mode === null
    ? channel.selectStory(id, options.renderTimeoutMs)
    : channel.selectStory(id, options.renderTimeoutMs, mode);

/** Settle the selected story and screenshot it. */
async function shoot(
  input: CaptureStoriesInput,
  at: Selecting,
  parameters: StoryCaptureParameters | undefined,
  renderMs: number,
): Promise<CaptureResult> {
  const settled = await settle(input, parameters);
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
  input: CaptureStoriesInput,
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
  input: CaptureStoriesInput,
  story: StoryIndexEntry,
  mode: CaptureMode | null,
): Selecting {
  return { story, mode, variant: mode?.name ?? defaultVariant, started: input.clock.now() };
}

/** Select the story (in `mode`, if any), then settle and screenshot it. */
async function captureSelection(
  input: CaptureStoriesInput,
  story: StoryIndexEntry,
  mode: CaptureMode | null,
): Promise<Captured | 'skipped'> {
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

function emptyResult(story: StoryIndexEntry): CaptureResult {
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

function elapsedMs(clock: Clock, since: Date): number {
  return clock.now().getTime() - since.getTime();
}

function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return storyErrorMessage(String(error));
  return error.message.trim() === '' ? `${error.name} thrown with no message` : error.message;
}
