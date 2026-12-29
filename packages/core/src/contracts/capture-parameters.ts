import { z } from 'zod';

import type { StoryCaptureParameters } from '../ports/storybook-channel.ts';
import { Modes, modesParameter } from './capture-modes.ts';
import { withNamedViewports } from './named-viewports.ts';
import { DiffThreshold } from './snapshot.ts';
import {
  diffParameters,
  parseStoryParameters,
  type ParsedStoryParameters,
} from './story-parameters.ts';

/** The longest `parameters.chromatic.delay` that is waited for: Chromatic's own time limit. */
const maxChromaticDelayMs = 15_000;

/**
 * The `parameters.chromatic` keys targus honours, so stories written for Chromatic capture
 * unchanged (ADR 0037). A known key with a bad value is an error, as for `parameters.targus`;
 * `unsupportedChromaticKeys` names the others.
 */
export const ChromaticParameters = z.object({
  disable: z.boolean().optional(),
  disableSnapshot: z.boolean().optional(),
  delay: z.number().min(0).optional(),
  modes: Modes.optional(),
  /** What Chromatic had before modes: a capture per width, in CSS pixels. */
  viewports: z.array(z.number().int().min(1).max(10_000)).optional(),
  /** CSS selectors of elements whose area is not compared. */
  ignoreSelectors: z.array(z.string().min(1)).optional(),
  diffThreshold: DiffThreshold.optional(),
  diffIncludeAntiAliasing: z.boolean().optional(),
  /** Read on a device, where true captures the screen only, as `fullHeight: false` (ADR 0071). */
  cropToViewport: z.boolean().optional(),
});
export type ChromaticParameters = z.infer<typeof ChromaticParameters>;

/** A story's raw parameters, as the preview reports them. */
export interface RawCaptureParameters {
  readonly targus?: unknown;
  readonly chromatic?: unknown;
  /** `parameters.viewport.options`: the viewports a mode can name. */
  readonly viewports?: unknown;
}

function isSet(value: unknown): boolean {
  return value !== undefined && value !== null;
}

function issuesText(issues: readonly z.core.$ZodIssue[]): string {
  return issues
    .map((issue) =>
      issue.path.length === 0 ? issue.message : `${issue.path.join('.')}: ${issue.message}`,
    )
    .join('; ');
}

/** One key of a raw parameters object, whatever the rest of it holds. */
function rawKey(raw: unknown, key: string): unknown {
  return typeof raw === 'object' && raw !== null
    ? (raw as Record<string, unknown>)[key]
    : undefined;
}

/** Whether the story asks to be left out: `targus.skip` decides, else what Chromatic is told. */
function isSkipped({ targus, chromatic }: RawCaptureParameters): boolean {
  const skip = rawKey(targus, 'skip');
  if (isSet(skip)) return skip === true;
  return rawKey(chromatic, 'disable') === true || rawKey(chromatic, 'disableSnapshot') === true;
}

/** The `parameters.targus` key that takes the place of a Chromatic one with another name. */
const targusNames: Readonly<Record<string, string>> = {
  viewports: 'modes',
  cropToViewport: 'fullHeight',
};

/**
 * `parameters.chromatic` without what `parameters.targus` sets itself: the story does not use that
 * value, so it cannot be wrong.
 */
function chromaticOnly({ targus, chromatic }: RawCaptureParameters): unknown {
  if (typeof chromatic !== 'object' || chromatic === null) return chromatic;
  const replaced = (key: string): boolean => isSet(rawKey(targus, targusNames[key] ?? key));
  return Object.fromEntries(Object.entries(chromatic).filter(([key]) => !replaced(key)));
}

function fromChromatic(chromatic: ChromaticParameters): StoryCaptureParameters {
  const { delay, viewports, ignoreSelectors, cropToViewport } = chromatic;
  const widths = viewports?.map((width) => [`${width}px`, { viewport: width }] as const);
  return {
    delay: delay === undefined ? null : Math.min(delay, maxChromaticDelayMs),
    skip: false,
    ...diffParameters(chromatic),
    ...modesParameter(chromatic.modes ?? (widths && Object.fromEntries(widths))),
    ...(cropToViewport === undefined ? {} : { fullHeight: !cropToViewport }),
    ...(ignoreSelectors === undefined ? {} : { ignoreSelectors }),
  };
}

/**
 * The capture parameters of a story. Each one comes from `parameters.targus` when the story sets
 * it there, else from its Chromatic equivalent, else it is the default (ADR 0055). A story that is
 * to be skipped is skipped even when its other parameters are invalid.
 */
export function parseCaptureParameters(raw: RawCaptureParameters): ParsedStoryParameters {
  if (isSkipped(raw)) return { ok: true, parameters: { delay: null, skip: true } };
  const targus = parseStoryParameters(withNamedViewports(raw.targus, raw.viewports));
  if (!targus.ok || !isSet(raw.chromatic)) return targus;
  const parsed = ChromaticParameters.safeParse(
    withNamedViewports(chromaticOnly(raw), raw.viewports),
  );
  if (!parsed.success) {
    return {
      ok: false,
      message: `invalid parameters.chromatic: ${issuesText(parsed.error.issues)}`,
    };
  }
  const chromatic = fromChromatic(parsed.data);
  const delay = targus.parameters.delay ?? chromatic.delay;
  return { ok: true, parameters: { ...chromatic, ...targus.parameters, delay } };
}

/** Values of keys targus does not read that ask for what a web capture does anyway. */
const alreadyDone: Readonly<Record<string, unknown>> = {
  pauseAnimationAtEnd: true,
  prefersReducedMotion: 'reduce',
  forcedColors: 'none',
  cropToViewport: false,
};

/** A key that is read on a device and does nothing on the web, where these keys are listed. */
const deviceOnlyKey = 'cropToViewport';

/** The keys of a raw `parameters.chromatic` that ask for something targus does not do. */
export function unsupportedChromaticKeys(chromatic: unknown): string[] {
  if (typeof chromatic !== 'object' || chromatic === null) return [];
  return Object.entries(chromatic)
    .filter(
      ([key, value]) =>
        isSet(value) && (key === deviceOnlyKey || !(key in ChromaticParameters.shape)),
    )
    .filter(([key, value]) => alreadyDone[key] !== value)
    .map(([key]) => key);
}
