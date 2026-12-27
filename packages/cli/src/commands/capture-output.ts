import type { SkippedStory, StorybookChannel } from '@targus/core';

import { clippedLines } from '../capture/clipped-lines.ts';
import type { CaptureProgress } from '../capture/capture-stories.ts';
import type { CaptureManifest } from '../capture/manifest.ts';
import { variantLabel } from '../capture/variant.ts';
import { missingImagesLines, ownAppearanceLines } from '../capture/warned-lines.ts';

export function progressLine({ index, total, result, skipped }: CaptureProgress): string {
  const position = `${index + 1}/${total} ${variantLabel(result.id, result.variant)}`;
  if (skipped) return `${position} SKIPPED (by its parameters)`;
  if (result.error !== null) return `${position} ERROR ${result.error.slice(0, 160)}`;
  const unstable = result.stable ? '' : ` UNSTABLE after ${result.attempts} attempts`;
  const tall =
    result.tall === undefined ? '' : ` ${result.tall.points} pt tall (${result.tall.shots} shots)`;
  const line = `${position} render=${result.renderMs}ms total=${result.captureMs}ms${tall}${unstable}`;
  return result.notMeasured === undefined ? line : `${line}\n  ${notCaptured(result.notMeasured)}`;
}

/** Why what is below the fold is missing: of one story, or of every story of the app. */
export const notCaptured = (reason: string): string =>
  `content below the fold is not captured: ${reason}`;

/** Human summary printed after a capture: counts, failures, unstable ids and timings. */
export function formatCaptureSummary(manifest: CaptureManifest): string[] {
  const { summary } = manifest;
  const lines = [
    `captured ${summary.captured}/${summary.storyCount} snapshots in ${(summary.durationMs / 1000).toFixed(1)}s`,
    `failed: ${summary.failed}`,
    `never held still (${summary.unstable.length}): ${summary.unstable.join(', ') || 'none'}`,
  ];
  if (summary.blank.length > 0)
    lines.push(`blank (${summary.blank.length}): ${summary.blank.join(', ')}`);
  // Only a hint: two stories may well look the same.
  if (summary.duplicateHashes.length > 0) {
    const groups = summary.duplicateHashes.map((ids) => ids.join(' = '));
    lines.push(`identical images (${groups.length}): ${groups.join('; ')}`);
  }
  lines.push(
    ...clippedLines(manifest),
    ...missingImagesLines(manifest),
    ...ownAppearanceLines(manifest),
  );
  if (summary.skipped.length > 0) lines.push(...skippedLines(summary.skipped));
  if (summary.perStoryMs !== null) {
    const { mean, median, p90, max } = summary.perStoryMs;
    lines.push(`per story: mean ${mean}ms, median ${median}ms, p90 ${p90}ms, max ${max}ms`);
  }
  for (const story of manifest.stories) {
    if (story.error !== null) lines.push(errorLine(story.id, story.variant, story.error));
  }
  return lines;
}

/** The stories their parameters skip, by name, and how many --filter or --limit left out. */
export function skippedLines(skipped: readonly SkippedStory[]): string[] {
  const own = skipped.filter(({ reason }) => reason === 'parameter');
  const rest = skipped.filter(({ reason }) => reason === 'filter').length;
  return [
    ...(own.length === 0
      ? []
      : [`skipped (${own.length}): ${own.map(({ storyId }) => storyId).join(', ')}`]),
    ...(rest === 0 ? [] : [`left out by --filter or --limit: ${rest}`]),
  ];
}

function errorLine(id: string, variant: string, error: string): string {
  return `error ${variantLabel(id, variant)}: ${error}`;
}

const noDecoratorWarning =
  'warning: the app does not run the withTargus decorator, so a story that throws is captured as ' +
  'a picture of an error box: add withTargus to `decorators` in .rnstorybook/preview.tsx';

/** Whether stories rendered and none of them reported through `withTargus`. */
export function decoratorWarning(
  { decorated }: StorybookChannel,
  { summary }: CaptureManifest,
): string[] {
  return decorated === false && summary.captured > 0 ? [noDecoratorWarning] : [];
}
