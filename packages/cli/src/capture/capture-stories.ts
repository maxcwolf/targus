import type { BuildStories, SkippedStory, StoryIndexEntry } from '@targus/core';

import {
  captureStory,
  elapsedMs,
  emptyResult,
  type CaptureResult,
  type CaptureStoryInput,
} from './capture-story.ts';
import { StoryEndedAppError } from './device-app.ts';
import { defaultSettings, DeviceSwitch } from './device-variants.ts';
import { selectStories } from './select-stories.ts';
import { describeCaptured, mergeDetails } from './story-details.ts';

export type { CaptureDevice, CaptureOptions, CaptureResult } from './capture-story.ts';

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

export interface CaptureStoriesInput extends CaptureStoryInput {
  /** Stories to capture; defaults to the index the app reports. */
  readonly stories?: readonly StoryIndexEntry[];
  readonly onProgress?: (progress: CaptureProgress) => void;
}

/** `captureStory`; on a device, a story that ends the app is an error like any other (ADR 0065). */
async function captureOne(
  input: CaptureStoriesInput,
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
    return [{ ...emptyResult(story), error: error.message }];
  }
}

/** Have the app say, before the first story, when it does not follow the run's appearance. */
async function checkAppearance({ device, channel, options }: CaptureStoriesInput): Promise<void> {
  if (device === undefined) return;
  const base = defaultSettings(device);
  await new DeviceSwitch(device.driver, base, channel, options.renderTimeoutMs).to(base);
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
  if (stories.length > 0) await checkAppearance(input);
  for (const [position, story] of stories.entries()) {
    const outcome = await captureOne(input, story);
    input.signal?.throwIfAborted();
    details.push(await describeCaptured(channel, story, outcome === 'skipped' ? [] : outcome));
    if (outcome === 'skipped') {
      skipped.push({ storyId: story.id, reason: 'parameter' });
      input.onProgress?.({
        index: position,
        total: stories.length,
        result: emptyResult(story),
        skipped: true,
      });
      continue;
    }
    results.push(...outcome);
    for (const result of outcome) {
      input.onProgress?.({ index: position, total: stories.length, result, skipped: false });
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
