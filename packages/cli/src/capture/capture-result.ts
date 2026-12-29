import type { StoryIndexEntry } from '@targus/core';

import type { PictureFacts } from './settle.ts';
import type { StoryDiff } from './story-diff.ts';
import { defaultVariant } from './variant.ts';

/** What came of capturing one story in one variant. */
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
  /** What the image could not show of the story (ADR 0071); absent for an error. */
  readonly clipped?: PictureFacts['clipped'] | undefined;
  /** Set when the image is taller than the screen. */
  readonly tall?: PictureFacts['tall'] | undefined;
  readonly notMeasured?: PictureFacts['notMeasured'] | undefined;
  /** Set when remote images may be missing in the image: how many failed, or took too long. */
  readonly missingImages?: number | undefined;
  /** Set when the story was to be in the other appearance, and sets this one itself. */
  readonly ownAppearance?: string | undefined;
}

/** What is known of a story before it is captured, or when that failed. */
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

/** Two variants with one name would be saved as one snapshot: that name fails instead. */
export function failRepeated(results: readonly CaptureResult[]): CaptureResult[] {
  const names = results.map((result) => result.variant);
  return results
    .filter((result, at) => names.indexOf(result.variant) === at)
    .map((result) => {
      if (names.lastIndexOf(result.variant) === names.indexOf(result.variant)) return result;
      const error = `two variants of this story are named ${result.variant}: rename a mode`;
      return { ...emptyResult(result), variant: result.variant, error };
    });
}
