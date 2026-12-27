import {
  type CaptureMode,
  type Clock,
  type DeviceDriver,
  type StoryCaptureParameters,
  type StoryIndexEntry,
  type StorybookChannel,
} from '@targus/core';

import { AppHungError } from './app-hung-error.ts';
import { emptyResult, failRepeated, type CaptureResult } from './capture-result.ts';
import type { CompareImages } from './compare-images.ts';
import type { DeviceApp } from './device-app.ts';
import type { DeviceSession, LaterSession } from './device-session.ts';
import {
  defaultSettings,
  DeviceSwitch,
  extraSettings,
  variantName,
  type DeviceRunSettings,
  type DeviceSettings,
} from './device-variants.ts';
import { FullHeight, type FullHeightDeps } from './full-height.ts';
import { readPngSize, type PngSize } from './png.ts';
import type { StorySelection } from './select-stories.ts';
import { settle, type SettleInput } from './settle.ts';
import { errorMessage, storyErrorMessage } from './story-error.ts';
import { defaultVariant } from './variant.ts';

export interface CaptureOptions extends StorySelection {
  /** Wait after `storyRendered` before the first screenshot; doubled on each retry. */
  readonly settleMs: number;
  /** Gap between the first two screenshots of the stability check. */
  readonly stabilityGapMs: number;
  readonly renderTimeoutMs: number;
  readonly maxAttempts: number;
}

/** A device, whose own settings a story can be captured in. */
export interface CaptureDevice extends DeviceRunSettings {
  readonly driver: Pick<DeviceDriver, 'setAppearance' | 'setContentSize'>;
  /** The app, which is started again when a story has ended it or left a dialog open. */
  readonly app: DeviceApp;
  /** Set when the app does not live through a change of the settings, as on Android (ADR 0072). */
  readonly session?: DeviceSession;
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
  /** Captures stories whole that are taller than the screen, on a device that can. */
  readonly fullHeights?: FullHeightDeps | undefined;
  readonly options: CaptureOptions;
  readonly clock: Clock;
  readonly sleep: (ms: number) => Promise<void>;
  readonly hash: (bytes: Uint8Array) => string;
  readonly compareImages: CompareImages;
  /** `screen` is the size of the screen, when the image is taller. */
  readonly isBlank?: (png: Uint8Array, screen?: PngSize) => boolean;
}

/** How often a story is photographed before giving up on an app that keeps replacing it. */
const maxShots = 3;

/** The modes to capture a story in, or `null` for one default capture. */
function modesOf(
  input: CaptureStoryInput,
  parameters: StoryCaptureParameters | undefined,
): readonly CaptureMode[] | null {
  return input.channel.supportsModes === true ? (parameters?.modes ?? null) : null;
}

/**
 * Bring the story on screen into `settings` and wait until the app has drawn it (ADR 0065). One that
 * failed in the settings before, or on the way to these, is given a new start in them.
 */
async function enterSettings(
  input: CaptureStoryInput,
  change: DeviceSwitch,
  { story, mode }: Pick<Selecting, 'story' | 'mode'>,
  settings: DeviceSettings,
): Promise<void> {
  if (!(await change.to(settings))) {
    const { appearance, contentSize } = settings;
    throw new Error(
      `timeout after ${input.options.renderTimeoutMs}ms: the app is still drawing the story in ` +
        `${appearance} mode at text size ${contentSize}`,
    );
  }
  if (input.channel.shownStory?.(story.id).kind !== 'error') return;
  const selection = await select(input, story.id, mode);
  if (selection.kind === 'error') throw new Error(storyErrorMessage(selection.message));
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
  const { channel, options } = input;
  const base = defaultSettings(device);
  const change = new DeviceSwitch(device.driver, base, channel, options.renderTimeoutMs);
  const results: CaptureResult[] = [];
  try {
    for (const settings of extras) {
      const variant = variantName(mode?.name ?? null, settings, device);
      const at: Selecting = { ...selecting(input, story, mode), variant };
      try {
        await enterSettings(input, change, at, settings);
        results.push(await shootStory(input, at, parameters, 0));
      } catch (error) {
        results.push(failedCapture(input, at, error, 0));
      }
    }
  } finally {
    await change.to(base);
    await input.sleep(options.settleMs);
  }
  return results;
}

/** A capture that worked, then one for each of the story's extra settings on a device. */
async function withSettings(
  input: CaptureStoryInput,
  at: Pick<Selecting, 'story' | 'mode'>,
  { result, parameters }: Captured,
): Promise<CaptureResult[]> {
  const { device } = input;
  if (device === undefined || result.error !== null) return [result];
  if (device.session === undefined) {
    return [result, ...(await captureSettings(input, device, at, parameters))];
  }
  if (device.session.kind === 'first') {
    for (const settings of extraSettings(parameters, device)) {
      device.session.defer({ ...at, settings });
    }
  }
  return [result];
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
  if (input.device?.session?.kind === 'later') {
    return captureLater(input, story, input.device.session);
  }
  const first = await captureSelection(input, story, null);
  if (first === 'skipped') return 'skipped';
  const { modes } = first;
  if (modes === null) return first.results;
  if (modes.length === 0) return 'skipped';
  const results: CaptureResult[] = [];
  for (const mode of modes) {
    const captured = await captureSelection(input, story, mode);
    if (captured !== 'skipped') results.push(...captured.results);
  }
  return failRepeated(results);
}

/** The variants of `story` that wait for this session. Each has a result, whatever happens. */
async function captureLater(
  input: CaptureStoryInput,
  story: StoryIndexEntry,
  session: LaterSession,
): Promise<CaptureResult[]> {
  const results: CaptureResult[] = [];
  for (const mode of session.modesOf(story.id)) {
    const captured = await captureSelection(input, story, mode);
    if (captured !== 'skipped' && captured.results.length > 0) results.push(...captured.results);
    else {
      const error = new Error('the story has other parameters than in the default settings');
      results.push(failedCapture(input, selecting(input, story, mode), error, 0));
    }
  }
  return results;
}

/** What one selection came to. */
interface CapturedSelection {
  readonly results: CaptureResult[];
  /** The modes to capture the story in instead; null when it was captured as it was selected. */
  readonly modes: readonly CaptureMode[] | null;
}

/**
 * Select the story in `mode` and capture it there in each of its settings. A native dialog that an
 * earlier selection opened lies over this one, and nothing but a new start of the app closes it
 * (ADR 0062). One that opens now may still be the late doing of an earlier story, unless the app is
 * new, so the story is then captured again in a new one (ADR 0065).
 */
async function captureSelection(
  input: CaptureStoryInput,
  story: StoryIndexEntry,
  mode: CaptureMode | null,
): Promise<CapturedSelection | 'skipped'> {
  for (;;) {
    await closeDialog(input);
    const isOwnDialog = input.device?.app.takeFresh() ?? true;
    const captured = await selectAndShoot(input, story, mode);
    if (captured === 'skipped') return 'skipped';
    // The default selection only reads the modes; each mode is then captured on its own.
    const modes = mode === null ? modesOf(input, captured.parameters) : null;
    if (modes !== null) return { results: [], modes };
    const results = await withSettings(input, { story, mode }, captured);
    if (isOwnDialog || input.channel.dialogOpened !== true) return { results, modes: null };
  }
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

/** Settle the selected story and screenshot it, whole unless its author wants the screen. */
async function shoot(
  input: CaptureStoryInput,
  at: Selecting,
  parameters: StoryCaptureParameters | undefined,
  renderMs: number,
): Promise<CaptureResult> {
  const { fullHeights } = input;
  const whole =
    parameters?.fullHeight === false || fullHeights === undefined
      ? undefined
      : new FullHeight(fullHeights, at.story.id);
  const prepare = whole === undefined ? undefined : () => whole.prepare();
  const isDevice = input.device !== undefined;
  const { screen, ...settled } = await settle({ ...input, isDevice, prepare }, parameters).finally(
    () => whole?.restore(),
  );
  return {
    ...emptyResult(at.story),
    variant: at.variant,
    ...settled,
    ...readPngSize(settled.png),
    hash: input.hash(settled.png),
    blank: input.isBlank ? input.isBlank(settled.png, screen) : null,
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
  const { device } = input;
  const variant =
    device?.session?.kind === 'later'
      ? variantName(mode?.name ?? null, device.session.settings, device)
      : (mode?.name ?? defaultVariant);
  return { story, mode, variant, started: input.clock.now() };
}

async function closeDialog({ channel, device }: CaptureStoryInput): Promise<void> {
  if (channel.dialogOpened === true) await device?.app.relaunch(', to close a native dialog');
}

/** Select the story (in `mode`, if any), then settle and screenshot it. */
async function selectAndShoot(
  input: CaptureStoryInput,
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
    if (mode === null && modesOf(input, parameters) !== null) {
      return { result: emptyResult(story), ...withParameters };
    }
    return { result: await shootStory(input, at, parameters, renderMs), ...withParameters };
  } catch (error) {
    const ms = renderMs ?? elapsedMs(input.clock, at.started);
    return { result: failedCapture(input, at, error, ms) };
  }
}

export function elapsedMs(clock: Clock, since: Date): number {
  return clock.now().getTime() - since.getTime();
}
