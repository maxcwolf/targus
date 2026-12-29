import type {
  Appearance,
  CaptureMode,
  Clock,
  DeviceDriver,
  StoryCaptureParameters,
  StoryIndexEntry,
  StorybookChannel,
} from '@targus/core';

import { AppHungError } from './app-hung-error.ts';
import { emptyResult, type CaptureResult } from './capture-result.ts';
import type { CompareImages } from './compare-images.ts';
import type { DeviceApp } from './device-app.ts';
import type { DeviceSession } from './device-session.ts';
import { otherAppearance, variantName, type DeviceRunSettings } from './device-variants.ts';
import { FullHeight, type FullHeightDeps } from './full-height.ts';
import { NeverInFrontError } from './never-in-front-error.ts';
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

/** Where one selection started, and the variant it captures. */
export interface Selecting {
  readonly story: StoryIndexEntry;
  readonly mode: CaptureMode | null;
  readonly variant: string;
  /** The appearance the variant is named after, if any. */
  readonly appearance: Appearance | null;
  readonly started: Date;
}

export function selecting(
  input: CaptureStoryInput,
  story: StoryIndexEntry,
  mode: CaptureMode | null,
): Selecting {
  const { device } = input;
  const at = { story, mode, started: input.clock.now() };
  if (device?.session?.kind !== 'later') {
    return { ...at, variant: mode?.name ?? defaultVariant, appearance: null };
  }
  const { settings } = device.session;
  const variant = variantName(mode?.name ?? null, settings, device);
  return { ...at, variant, appearance: otherAppearance(settings, device) };
}

/** The result of a capture that failed. What is wrong with the app, and not the story, is thrown on. */
export function failedCapture(
  input: CaptureStoryInput,
  at: Selecting,
  error: unknown,
  renderMs: number,
): CaptureResult {
  if (error instanceof AppHungError || error instanceof NeverInFrontError) throw error;
  return {
    ...emptyResult(at.story),
    variant: at.variant,
    renderMs,
    captureMs: elapsedMs(input.clock, at.started),
    error: errorMessage(error),
  };
}

/** Select without a mode argument when there is none, as channels before modes expect. */
export const select = (
  { channel, options }: CaptureStoryInput,
  id: string,
  mode: CaptureMode | null,
) =>
  mode === null
    ? channel.selectStory(id, options.renderTimeoutMs)
    : channel.selectStory(id, options.renderTimeoutMs, mode);

/** What the story lacks, or does otherwise than its variant says, going by the app. */
function factsOf({ channel }: CaptureStoryInput, { story, appearance }: Selecting) {
  const missingImages = channel.missingImages?.(story.id) ?? 0;
  const own = appearance === null ? null : (channel.ownAppearance?.() ?? null);
  return {
    ...(missingImages === 0 ? {} : { missingImages }),
    ...(own === null || own === appearance ? {} : { ownAppearance: own }),
  };
}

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
    ...factsOf(input, at),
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
export async function shootStory(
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

export function elapsedMs(clock: Clock, since: Date): number {
  return clock.now().getTime() - since.getTime();
}
