import type { SkippedStory, StoryIndexEntry } from '@targus/core';

import {
  captureStory,
  elapsedMs,
  emptyResult,
  type CaptureResult,
  type CaptureStoryInput,
} from './capture-story.ts';
import { selectStories } from './select-stories.ts';

export { noErrorMessage, storyErrorMessage } from './capture-story.ts';
export type { CaptureDevice, CaptureOptions, CaptureResult } from './capture-story.ts';

export interface CaptureReport {
  readonly stories: readonly CaptureResult[];
  /** Stories left out on purpose, by their own parameters, `filter`, `limit` or `leaveOut`. */
  readonly skipped: readonly SkippedStory[];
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

/**
 * The capture loop proven by the capture spike (docs/capture-spike.md): select each story, wait for
 * the app to commit it, settle, take screenshots a moment apart and keep the first if they match.
 * On a mismatch retry with a doubled settle up to `maxAttempts`, then mark the story unstable.
 * Channel errors and timeouts are recorded per story and never thrown; only an aborted `signal` or
 * an app that hangs ends the loop early.
 */
export async function captureStories(input: CaptureStoriesInput): Promise<CaptureReport> {
  const { channel, clock, options } = input;
  const startedAt = clock.now();
  const index = input.stories ?? (await channel.getIndex());
  const { stories, skipped: notSelected } = selectStories(index, options);
  const results: CaptureResult[] = [];
  const skipped = [...notSelected];
  for (const [position, story] of stories.entries()) {
    const outcome = await captureStory(input, story);
    input.signal?.throwIfAborted();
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
    startedAt: startedAt.toISOString(),
    durationMs: elapsedMs(clock, startedAt),
  };
}
