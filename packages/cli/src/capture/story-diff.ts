import {
  defaultDiffThreshold,
  IgnoredRegion,
  isWithinDiffLimit,
  type DiffImagesOptions,
  type MeasuredDiff,
} from '@targus/core';
import { z } from 'zod';

const Regions = z.array(IgnoredRegion);

/** How one capture is diffed against its baseline (ADR 0055), as its manifest records it. */
export const StoryDiff = z.object({
  /** The per-pixel colour tolerance: the story's `diffThreshold`, or the default. */
  threshold: z.number().min(0).max(1),
  includeAntiAliasing: z.boolean(),
  /** What the story asks to ignore, and what the system draws over every app. */
  ignoredRegions: Regions,
  /** Where an unstable story moved; empty when it held still or its still part is not known. */
  movingRegions: Regions,
});
export type StoryDiff = z.infer<typeof StoryDiff>;

/** How a story is diffed that says nothing itself, as in a capture an older CLI wrote. */
export const defaultStoryDiff: StoryDiff = {
  threshold: defaultDiffThreshold,
  includeAntiAliasing: false,
  ignoredRegions: [],
  movingRegions: [],
};

/** Every rectangle the diff leaves out. */
export function leftOut(diff: StoryDiff): IgnoredRegion[] {
  return [...diff.ignoredRegions, ...diff.movingRegions];
}

/** `diff` as core's `diffImages` takes it. */
export function diffOptions(diff: StoryDiff): DiffImagesOptions {
  const { threshold, includeAntiAliasing } = diff;
  return { threshold, includeAntiAliasing, ignoredRegions: leftOut(diff) };
}

/**
 * Whether a story that did not settle is reported as `unstable` rather than judged. Where it moved
 * is left out of the diff, so a difference in what held still is a change like any other. Without
 * knowing what held still there is nothing to judge (ADR 0055).
 */
export function isUnjudged(
  story: { readonly stable: boolean; readonly diff?: StoryDiff | undefined },
  measured: MeasuredDiff,
  maxDiffPixels: number,
): boolean {
  if (story.stable) return false;
  const stillPartKnown = story.diff !== undefined && story.diff.movingRegions.length > 0;
  return !stillPartKnown || isWithinDiffLimit(measured, maxDiffPixels);
}
