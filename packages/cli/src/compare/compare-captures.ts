import { isWithinDiffLimit } from '@targus/core';

import type { CompareImages } from '../capture/compare-images.ts';
import { defaultStoryDiff, diffOptions, isUnjudged } from '../capture/story-diff.ts';
import { variantLabel } from '../capture/variant.ts';
import type { CaptureManifest, StoryRecord } from '../capture/manifest.ts';

/**
 * A story present in both captures, with how much of it differs from the baseline. Every
 * `id` in a comparison is the story id, or `id@mode` for a mode's variant.
 */
export interface ComparedStory {
  readonly id: string;
  readonly diffPixels: number;
  readonly ratio: number;
  readonly baselineFile: string;
  readonly currentFile: string;
}

export interface ChangedStory extends ComparedStory {
  /** The pixelmatch diff image, or `null` when the comparer made none. */
  readonly diffPng: Uint8Array | null;
}

export interface StoryRef {
  readonly id: string;
}

export interface ErroredStory extends StoryRef {
  readonly error: string;
}

/** The outcome of `targus compare`, before it is written to disk. */
export interface CaptureComparison {
  readonly maxDiffPixels: number;
  readonly changed: readonly ChangedStory[];
  readonly new: readonly StoryRef[];
  readonly removed: readonly StoryRef[];
  readonly unchanged: readonly ComparedStory[];
  /** The current capture never settled, and no change shows in what held still (ADR 0055). */
  readonly unstable: readonly ComparedStory[];
  /** The story errored in the current capture, so there is nothing to diff. */
  readonly errored: readonly ErroredStory[];
}

export interface CompareCapturesInput {
  readonly current: CaptureManifest;
  readonly baseline: CaptureManifest;
  /** How many pixels may differ in a story that counts as unchanged (ADR 0055). */
  readonly maxDiffPixels: number;
  /** Load the PNG a manifest record points to; `side` says which capture it belongs to. */
  readonly loadPng: (side: 'current' | 'baseline', file: string) => Promise<Uint8Array>;
  readonly compareImages: CompareImages;
}

interface Buckets {
  changed: ChangedStory[];
  new: StoryRef[];
  unchanged: ComparedStory[];
  unstable: ComparedStory[];
  errored: ErroredStory[];
}

/** Sort every current story into changed / new / unchanged / unstable / errored, plus removed. */
export async function compareCaptures(input: CompareCapturesInput): Promise<CaptureComparison> {
  const baselineByLabel = new Map(input.baseline.stories.map((story) => [labelOf(story), story]));
  const currentLabels = new Set(input.current.stories.map(labelOf));
  // A story the current capture skipped is absent on purpose.
  const skipped = new Set(input.current.summary.skipped.map(({ storyId }) => storyId));
  const buckets: Buckets = { changed: [], new: [], unchanged: [], unstable: [], errored: [] };
  for (const story of input.current.stories) {
    await classify(input, buckets, story, baselineByLabel.get(labelOf(story)));
  }
  const removed = input.baseline.stories
    .filter((story) => !skipped.has(story.id) && !currentLabels.has(labelOf(story)))
    .map((story) => ({ id: labelOf(story) }));
  return { maxDiffPixels: input.maxDiffPixels, ...buckets, removed };
}

function labelOf(story: StoryRecord): string {
  return variantLabel(story.id, story.variant);
}

async function classify(
  input: CompareCapturesInput,
  buckets: Buckets,
  current: StoryRecord,
  baseline: StoryRecord | undefined,
): Promise<void> {
  if (current.file === null) {
    buckets.errored.push({ id: labelOf(current), error: current.error ?? 'no capture' });
    return;
  }
  if (baseline === undefined || baseline.file === null) {
    buckets.new.push({ id: labelOf(current) });
    return;
  }
  const files = { id: labelOf(current), baselineFile: baseline.file, currentFile: current.file };
  const comparison =
    current.hash !== null && current.hash === baseline.hash
      ? { ratio: 0, diffPixels: 0, sizeChanged: false, diffPng: null }
      : input.compareImages(
          await input.loadPng('baseline', baseline.file),
          await input.loadPng('current', current.file),
          diffOptions(current.diff ?? defaultStoryDiff),
        );
  const { diffPixels, ratio, diffPng } = comparison;
  const compared = { ...files, diffPixels, ratio };
  if (isUnjudged(current, comparison, input.maxDiffPixels)) buckets.unstable.push(compared);
  else if (isWithinDiffLimit(comparison, input.maxDiffPixels)) buckets.unchanged.push(compared);
  else buckets.changed.push({ ...compared, diffPng });
}
