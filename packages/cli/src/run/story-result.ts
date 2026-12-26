import {
  compareSnapshot,
  type BaselineEntry,
  type MeasuredDiff,
  type SnapshotState,
  type StoryResult,
} from '@targus/core';

import { storyErrorMessage, type CaptureResult } from '../capture/capture-stories.ts';
import type { CompareImages } from '../capture/compare-images.ts';
import { defaultStoryDiff, diffOptions, isUnjudged, leftOut } from '../capture/story-diff.ts';
import type { TargusApi } from './targus-api.ts';

/** What judging one story needs besides the story and its baseline. */
export interface StoryJudge {
  readonly api: Pick<TargusApi, 'getImage'>;
  readonly compareImages: CompareImages;
  readonly hash: (bytes: Uint8Array) => string;
  readonly isBlank: (png: Uint8Array) => boolean;
  /**
   * How many pixels may differ in an `unchanged` story: the server's limit, from
   * `POST /api/builds`, so a story the server stores as changed has a diff image (ADR 0028).
   */
  readonly maxDiffPixels: number;
}

/** A diff image to upload, named by its sha256. */
export interface DiffImage {
  readonly hash: string;
  readonly png: Uint8Array;
}

export interface StoryOutcome {
  readonly result: StoryResult;
  readonly diff: DiffImage | null;
}

/** What the result of a story without a diff says about it. */
const notMeasured = {
  diffRatio: null,
  diffPixels: null,
  diffThreshold: null,
  diffIncludeAntiAliasing: null,
  sizeChanged: false,
};

/** A capture that produced an image; anything else is an `error` result. */
export interface CapturedStory extends CaptureResult {
  readonly png: Uint8Array;
  readonly hash: string;
}

export function isCaptured(story: CaptureResult): story is CapturedStory {
  return story.error === null && story.png !== null && story.hash !== null;
}

/**
 * A story whose render errored: no image, so nothing to diff (ADR 0004, rule 6). The message is
 * never empty, even from a capture an older CLI wrote, as the server requires one. It still names
 * the baseline it was offered, as every result does (ADR 0032).
 */
export function errorResult(
  story: CaptureResult,
  baseline: BaselineEntry | undefined,
): StoryResult {
  return {
    storyId: story.id,
    variant: story.variant,
    title: story.title,
    name: story.name,
    state: 'error',
    imageHash: null,
    width: null,
    height: null,
    baselineHash: baseline?.imageHash ?? null,
    diffHash: null,
    ...notMeasured,
    ignoredRegions: [],
    error: story.error === null ? 'the story produced no capture' : storyErrorMessage(story.error),
    blank: false,
  };
}

interface Diffed extends MeasuredDiff {
  readonly diffPng: Uint8Array | null;
  /** What the result says about the diff: how it was measured, and what it measured. */
  readonly measured: Pick<StoryResult, keyof typeof notMeasured>;
}

/**
 * Download the baseline and diff it the way the story's capture asks for (ADR 0055), but only when
 * the hashes differ (ADR 0003).
 */
async function diffAgainst(
  story: CapturedStory,
  baseline: BaselineEntry | undefined,
  judge: StoryJudge,
): Promise<Diffed> {
  if (baseline === undefined) return { ...notMeasured, diffPng: null, measured: notMeasured };
  const how = story.diff ?? defaultStoryDiff;
  const { ratio, diffPixels, sizeChanged, diffPng } =
    baseline.imageHash === story.hash
      ? { ratio: 0, diffPixels: 0, sizeChanged: false, diffPng: null }
      : judge.compareImages(
          await judge.api.getImage(baseline.imageHash),
          story.png,
          diffOptions(how),
        );
  return {
    diffPixels,
    sizeChanged,
    diffPng,
    measured: {
      diffRatio: ratio,
      diffPixels,
      sizeChanged,
      diffThreshold: how.threshold,
      diffIncludeAntiAliasing: how.includeAntiAliasing,
    },
  };
}

/** Whether the review UI shows the diff image of a story in `state`. */
const isShown = (state: SnapshotState): boolean => state === 'changed' || state === 'unstable';

/**
 * Classify a captured story against its baseline with core's `compareSnapshot` (so the CLI and
 * the server agree on `new`, `unchanged`, `unstable` and `changed`). Approvals are the server's
 * business, so none are passed here. A diff image is kept for `changed` and `unstable` stories,
 * which the review UI shows; a diff within the limit is not worth storing. The result names the
 * baseline it was diffed against, so the server can tell when that baseline moved before the
 * submit and drop the diff instead of applying it to another image (ADR 0032).
 */
export async function judgeStory(
  story: CapturedStory,
  baseline: BaselineEntry | undefined,
  judge: StoryJudge,
): Promise<StoryOutcome> {
  const { diffPixels, sizeChanged, diffPng, measured } = await diffAgainst(story, baseline, judge);
  const { maxDiffPixels } = judge;
  const unstable = isUnjudged(story, { diffPixels, sizeChanged }, maxDiffPixels);
  const { state } = compareSnapshot({
    current: { imageHash: story.hash, unstable, error: null },
    baseline: baseline ?? null,
    diffPixels,
    sizeChanged,
    maxDiffPixels,
    approvals: [],
  });
  const diff =
    diffPng !== null && isShown(state) ? { hash: judge.hash(diffPng), png: diffPng } : null;
  return {
    result: {
      storyId: story.id,
      variant: story.variant,
      title: story.title,
      name: story.name,
      state,
      imageHash: story.hash,
      width: story.width,
      height: story.height,
      baselineHash: baseline?.imageHash ?? null,
      diffHash: diff?.hash ?? null,
      ...measured,
      ignoredRegions: leftOut(story.diff ?? defaultStoryDiff),
      error: null,
      blank: story.blank ?? judge.isBlank(story.png),
    },
    diff,
  };
}
