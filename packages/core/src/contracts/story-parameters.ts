import { z } from 'zod';

import type { StoryCaptureParameters } from '../ports/storybook-channel.ts';
import { Appearance } from './build.ts';
import { Modes, modesParameter } from './capture-modes.ts';
import { ContentSize, extraContentSizes } from './content-size.ts';
import { DiffThreshold } from './snapshot.ts';

/** The longest `parameters.targus.delay` a story may ask for (ADR 0022). */
export const maxStoryDelayMs = 10_000;

/** Channel event the `withTargus` decorator emits once a story has committed (ADR 0022). */
export const storyParametersEvent = 'targus/storyParameters';

/**
 * `parameters.targus` as a story sets it. Unknown keys are ignored so a newer decorator field
 * does not break an older CLI; a known key with a bad value is an error, never a silent default.
 */
export const StoryParameters = z.object({
  delay: z.number().min(0).max(maxStoryDelayMs).optional(),
  skip: z.boolean().optional(),
  /** How far apart two colours may be and still be the same, 0 to 1 (ADR 0055). */
  diffThreshold: DiffThreshold.optional(),
  /** Count pixels that differ only by anti-aliasing (ADR 0055). */
  diffIncludeAntiAliasing: z.boolean().optional(),
  /**
   * Device only: capture the whole story when it is taller than the screen (ADR 0071). False
   * captures the screen. A web capture has the whole story anyway.
   */
  fullHeight: z.boolean().optional(),
  modes: Modes.optional(),
  /**
   * Device only: light and dark mode to capture the story in, beside the run's own (ADR 0062). A
   * web capture ignores it.
   */
  appearances: z.array(Appearance).max(Appearance.options.length).optional(),
  /**
   * Device only: system text sizes to capture the story at, each its own variant named after
   * the size, beside the default capture (ADR 0042). A web capture ignores it.
   */
  contentSizes: z.array(ContentSize).max(ContentSize.options.length).optional(),
});
export type StoryParameters = z.infer<typeof StoryParameters>;

/**
 * The `targus/storyParameters` payload: the story id and its raw `parameters.targus` and
 * `parameters.chromatic`. The app forwards the values unvalidated so the CLI, which owns the
 * bounds, can reject them by name, and leaves a key out when the story sets none (a
 * `z.unknown()` field is still required by zod).
 */
export const StoryParametersPayload = z.object({
  storyId: z.string().min(1),
  targus: z.unknown().optional(),
  chromatic: z.unknown().optional(),
  /** How many of the story's remote images failed, or took longer than the app waits (ADR 0062). */
  missingImages: z.number().optional().catch(undefined),
});
export type StoryParametersPayload = z.infer<typeof StoryParametersPayload>;

export type ParsedStoryParameters =
  | { readonly ok: true; readonly parameters: StoryCaptureParameters }
  | { readonly ok: false; readonly message: string };

/** The two diff settings a story and Chromatic have in common, without the ones not set. */
export function diffParameters({
  diffThreshold,
  diffIncludeAntiAliasing,
}: Pick<StoryParameters, 'diffThreshold' | 'diffIncludeAntiAliasing'>): Pick<
  StoryCaptureParameters,
  'diffThreshold' | 'diffIncludeAntiAliasing'
> {
  return {
    ...(diffThreshold === undefined ? {} : { diffThreshold }),
    ...(diffIncludeAntiAliasing === undefined ? {} : { diffIncludeAntiAliasing }),
  };
}

function isSkipped(targus: unknown): boolean {
  return typeof targus === 'object' && targus !== null && 'skip' in targus && targus.skip === true;
}

/**
 * Validate a story's raw `parameters.targus`. Absent (`undefined` or `null`) means defaults. A
 * story to skip is skipped even when its other parameters are invalid.
 */
export function parseStoryParameters(targus: unknown): ParsedStoryParameters {
  if (isSkipped(targus)) return { ok: true, parameters: { delay: null, skip: true } };
  if (targus === undefined || targus === null) {
    return { ok: true, parameters: { delay: null, skip: false } };
  }
  const parsed = StoryParameters.safeParse(targus);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) =>
      issue.path.length === 0 ? issue.message : `${issue.path.join('.')}: ${issue.message}`,
    );
    return { ok: false, message: `invalid parameters.targus: ${issues.join('; ')}` };
  }
  const { delay, skip, fullHeight, modes, appearances, contentSizes } = parsed.data;
  return {
    ok: true,
    parameters: {
      delay: delay ?? null,
      skip: skip ?? false,
      ...diffParameters(parsed.data),
      ...(fullHeight === undefined ? {} : { fullHeight }),
      ...modesParameter(modes),
      ...(appearances === undefined ? {} : { appearances }),
      ...(contentSizes === undefined ? {} : { contentSizes: extraContentSizes(contentSizes) }),
    },
  };
}
