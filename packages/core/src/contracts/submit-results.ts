import { z } from 'zod';

import { MaxDiffPixels } from './create-build.ts';
import { Clipped, diffMeasurement, ImageHash, SkipReason, SnapshotState } from './snapshot.ts';
import {
  maxStoryErrorLength,
  perStory,
  PositiveInteger,
  readableText,
  StoryId,
  VariantName,
} from './text.ts';

/** Longer than any title or name a person would read. */
const StoryLabel = readableText(500);

const StoryResultFields = z.object({
  storyId: StoryId,
  variant: VariantName.default('default'),
  /** Storybook's component title and story name, for grouping in the review UI. */
  title: StoryLabel.nullable().default(null),
  name: StoryLabel.nullable().default(null),
  state: SnapshotState,
  imageHash: ImageHash.nullable(),
  width: PositiveInteger.nullable(),
  height: PositiveInteger.nullable(),
  /** The baseline the CLI diffed against: the one `POST /api/builds` returned for the story. */
  baselineHash: ImageHash.nullable(),
  diffHash: ImageHash.nullable(),
  /** `diffPixels` as a share of the image, for display: the outcome depends on `diffPixels`. */
  diffRatio: z.number().min(0).max(1).nullable(),
  ...diffMeasurement,
  /** The capture is wider, narrower, taller or shorter than its baseline: always a change. */
  sizeChanged: z.boolean().default(false),
  /** A long message is cut, not refused. */
  error: readableText(maxStoryErrorLength).nullable(),
  /** Every pixel is the same colour, usually a capture taken before the story rendered. */
  blank: z.boolean(),
  /** What the capture could not show of the story; null when it shows all of it. */
  clipped: Clipped.nullable().default(null),
  /**
   * The one of `approvedImages` for this story that the capture is the same picture as, within the
   * limit on differing pixels (ADR 0056). The server uses it only if the approval still stands. An
   * `unstable` result with one was diffed against it, so `baselineHash` is that image.
   */
  matchedApprovalHash: ImageHash.nullable().default(null),
});
type StoryResultFields = z.infer<typeof StoryResultFields>;

/** A story that was left out has no result. It is named in the request's `skipped`. */
function refuseSkipped(result: StoryResultFields, ctx: z.RefinementCtx): void {
  if (result.state !== 'skipped') return;
  ctx.addIssue({
    code: 'custom',
    path: ['state'],
    message: 'a skipped story has no result: name it in `skipped`',
  });
}

/** A result's `error` matches its state: required for `error`, null for every other state. */
function checkError(result: StoryResultFields, ctx: z.RefinementCtx): void {
  if (result.state === 'error') {
    if (result.error === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['error'],
        message: 'an error result needs a non-empty error message',
      });
    }
    if (result.imageHash !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['imageHash'],
        message: 'an error result has no image, so imageHash must be null',
      });
    }
  } else if (result.error !== null) {
    ctx.addIssue({
      code: 'custom',
      path: ['error'],
      message: `a ${result.state} result must have error null; use state "error"`,
    });
  }
}

/** A diff is measured against a baseline, so a result without one has no diff (ADR 0032). */
function checkDiffHasBaseline(result: StoryResultFields, ctx: z.RefinementCtx): void {
  if (result.baselineHash !== null) return;
  for (const field of ['diffRatio', 'diffHash', 'diffPixels'] as const) {
    if (result[field] !== null) {
      ctx.addIssue({
        code: 'custom',
        path: [field],
        message: `a result with no baselineHash was not diffed, so ${field} must be null`,
      });
    }
  }
  if (result.sizeChanged) {
    ctx.addIssue({
      code: 'custom',
      path: ['sizeChanged'],
      message: 'a result with no baselineHash has no size to differ from',
    });
  }
}

/**
 * One story's outcome as measured by the CLI on the CI runner (ADR 0016). A story whose render
 * errored has state `error`, a non-empty `error` and no image (ADR 0004, rule 6); every other
 * state has `error` null. `baselineHash` is the baseline `POST /api/builds` gave the CLI for the
 * story, which its diff was measured against, or null when it gave none.
 * The server keeps the diff only when that is still the story's baseline at submit (ADR 0032).
 */
export const StoryResult = StoryResultFields.superRefine((result, ctx) => {
  refuseSkipped(result, ctx);
  checkError(result, ctx);
  checkDiffHasBaseline(result, ctx);
});
export type StoryResult = z.infer<typeof StoryResult>;

/**
 * A story the run left out on purpose, and why. It is named by its id alone, since its variants are
 * known only from rendering it: every variant of the story that the baseline has and the results do
 * not keeps its baseline, where it would otherwise be `removed` (ADR 0056).
 */
export const SkippedStory = z.object({ storyId: StoryId, reason: SkipReason });
export type SkippedStory = z.infer<typeof SkippedStory>;

/**
 * `POST /api/builds/:id/results` request body: every captured story's result, the stories left out
 * on purpose, the run duration, and the `maxDiffPixels` the CLI judged with, which is the one
 * `POST /api/builds` returned. The server rejects results judged with any other limit (ADR 0028).
 * With `autoAccept` the server approves the changed and new stories as it stores them, and signs for
 * it itself (ADR 0058). Removals that need confirming still wait for a reviewer.
 * A request that names no story at all is refused: every baseline story would be `removed`, so a
 * broken story glob would empty the baseline.
 */
export const SubmitResultsRequest = z
  .object({
    results: perStory(StoryResult),
    /** Absent from the requests of a CLI that predates it. */
    skipped: perStory(SkippedStory).default([]),
    durationMs: z.number().int().nonnegative(),
    maxDiffPixels: MaxDiffPixels,
    /** `--auto-accept-changes`. */
    autoAccept: z.boolean().optional(),
  })
  .refine(({ results, skipped }) => results.length + skipped.length > 0, {
    path: ['results'],
    message: 'no story results: an empty build would mark every baseline story removed',
  });
export type SubmitResultsRequest = z.infer<typeof SubmitResultsRequest>;
