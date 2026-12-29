import type { BuildStories, SkippedStory, StoryIndexEntry } from '@targus/core';

import { emptyResult, type CaptureResult } from './capture-result.ts';
import { captureStory, elapsedMs, type CaptureStoryInput } from './capture-story.ts';
import { StoryEndedAppError } from './device-app.ts';
import { laterVariants } from './device-session.ts';
import { defaultSettings, DeviceSwitch } from './device-variants.ts';
import type { FullHeightDeps } from './full-height.ts';
import { selectStories } from './select-stories.ts';
import { describeCaptured, mergeDetails } from './story-details.ts';

export type { CaptureResult } from './capture-result.ts';
export type { CaptureDevice, CaptureOptions } from './capture-story.ts';

export interface CaptureReport {
  readonly stories: readonly CaptureResult[];
  /** Stories left out on purpose, by their own parameters, `filter`, `limit` or `leaveOut`. */
  readonly skipped: readonly SkippedStory[];
  /** What Storybook said of the stories, for the review UI; absent in an older capture. */
  readonly details?: BuildStories | undefined;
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

export interface CaptureStoriesInput extends Omit<CaptureStoryInput, 'fullHeights'> {
  /** Stories to capture; defaults to the index the app reports. */
  readonly stories?: readonly StoryIndexEntry[];
  readonly onProgress?: (progress: CaptureProgress) => void;
  /** Told, with every story, why no story of the app can be captured below the fold. */
  readonly onNotMeasured?: (reason: string) => void;
}

/** Only a device needs it, and only a channel that can ask the app has it. */
function fullHeightsOf(input: CaptureStoriesInput): FullHeightDeps | undefined {
  const { channel, device, driver, sleep, onNotMeasured = () => undefined } = input;
  const surface = channel.surface?.bind(channel);
  if (device === undefined || surface === undefined) return undefined;
  return { surface, driver, sleep, onNotMeasured };
}

/** `captureStory`; on a device, a story that ends the app is an error like any other (ADR 0065). */
async function captureOne(
  input: CaptureStoryInput,
  story: StoryIndexEntry,
): Promise<CaptureResult[] | 'skipped'> {
  const { device, signal: stop } = input;
  if (device === undefined) return captureStory(input, story);
  const work = (ended: AbortSignal) =>
    captureStory(
      { ...input, signal: stop === undefined ? ended : AbortSignal.any([ended, stop]) },
      story,
    );
  try {
    return await device.app.capture(story.id, work, stop);
  } catch (error) {
    if (!(error instanceof StoryEndedAppError)) throw error;
    const failed = { ...emptyResult(story), error: error.message };
    // The captures of the sessions before stay: only what was to come in this one is lost.
    const variants = laterVariants(device, story.id);
    return variants?.map((variant) => ({ ...failed, variant })) ?? [failed];
  }
}

/** Have the app say, before the first story, when it does not follow the run's appearance. */
async function checkAppearance(
  { device, channel, options }: CaptureStoriesInput,
  stories: readonly StoryIndexEntry[],
): Promise<void> {
  // An app that starts anew for each setting has never been drawn in another.
  if (device === undefined || device.session !== undefined || stories.length === 0) return;
  const base = defaultSettings(device);
  await new DeviceSwitch(device.driver, base, channel, options.renderTimeoutMs).to(base);
}

/** What `onProgress` is told of one story: each of its captures, or that it was skipped. */
function progressOf(
  story: StoryIndexEntry,
  outcome: CaptureResult[] | 'skipped',
): Pick<CaptureProgress, 'result' | 'skipped'>[] {
  if (outcome === 'skipped') return [{ result: emptyResult(story), skipped: true }];
  return outcome.map((result) => ({ result, skipped: false }));
}

/**
 * The capture loop proven by the capture spike (docs/capture-spike.md): select each story, wait for
 * the app to commit it, settle, take screenshots a moment apart and keep the first if they match.
 * On a mismatch retry with a doubled settle up to `maxAttempts`, then mark the story unstable.
 * Channel errors and timeouts are recorded per story and never thrown; only an aborted `signal`, or
 * an app that no longer starts or that every story ends, ends the loop early.
 */
export async function captureStories(input: CaptureStoriesInput): Promise<CaptureReport> {
  const { channel, clock, options } = input;
  const startedAt = clock.now();
  const index = input.stories ?? (await channel.getIndex());
  const { stories, skipped: notSelected } = selectStories(index, options);
  const results: CaptureResult[] = [];
  const skipped = [...notSelected];
  const details: (BuildStories | null)[] = [];
  const fullHeights = fullHeightsOf(input);
  await checkAppearance(input, stories);
  for (const [position, story] of stories.entries()) {
    const outcome = await captureOne({ ...input, fullHeights }, story);
    input.signal?.throwIfAborted();
    const captured = outcome === 'skipped' ? [] : outcome;
    details.push(await describeCaptured(channel, story, captured));
    results.push(...captured);
    if (outcome === 'skipped') skipped.push({ storyId: story.id, reason: 'parameter' });
    for (const told of progressOf(story, outcome)) {
      input.onProgress?.({ index: position, total: stories.length, ...told });
    }
  }
  return {
    stories: results,
    skipped,
    details: mergeDetails(details),
    startedAt: startedAt.toISOString(),
    durationMs: elapsedMs(clock, startedAt),
  };
}
