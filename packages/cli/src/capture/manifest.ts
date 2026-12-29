import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  Appearance,
  BuildRuntime,
  BuildStories,
  BuildTarget,
  Clipped,
  Platform,
  SkippedStory,
  TargusError,
  type SourceModules,
} from '@targus/core';
import { z } from 'zod';

import { summarizeIssues } from '../errors/zod-summary.ts';
import { packModules } from '../only-changed/module-list.ts';
import type { CaptureReport, CaptureResult } from './capture-stories.ts';
import { StoryDiff } from './story-diff.ts';
import { defaultVariant, fileStem, variantLabel } from './variant.ts';

const Ms = z.number().int().nonnegative();

const StoryRecord = z.object({
  id: z.string(),
  /** The mode the story was captured in (`default` without modes); absent in older manifests. */
  variant: z.string().min(1).default(defaultVariant),
  title: z.string(),
  name: z.string(),
  /**
   * The PNG beside the manifest, or `null` when the story errored. A capture may come from a job that
   * ran someone else's code, so it cannot name a file elsewhere to be published.
   */
  file: z
    .string()
    .refine((file) => path.basename(file) === file, 'is not a file beside the manifest')
    .nullable(),
  hash: z.string().nullable(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  renderMs: Ms,
  captureMs: Ms,
  attempts: z.number().int().nonnegative(),
  stable: z.boolean(),
  blank: z.boolean().nullable(),
  error: z.string().nullable(),
  /** How to diff the capture (ADR 0055); absent for an error, and in older manifests. */
  diff: StoryDiff.optional(),
  /** What the image could not show of the story (ADR 0071). */
  clipped: Clipped.nullable().default(null),
  /** For an image taller than the screen: its height in points, and its screenshots. */
  tall: z.object({ points: z.number().int(), shots: z.number().int() }).optional(),
  /** Why it is not known whether there is more of the story, or why that is not in the image. */
  notMeasured: z.string().optional(),
  /** How many remote images failed or took too long, so that they may be missing in the image. */
  missingImages: z.number().int().optional(),
  /** The appearance in the image, when the story sets it itself and it is not the variant's. */
  ownAppearance: z.string().optional(),
});
export type StoryRecord = z.infer<typeof StoryRecord>;

/** A story its own parameters skipped, as manifests recorded it when that was the only reason. */
const SkippedId = z
  .string()
  .transform((storyId): SkippedStory => ({ storyId, reason: 'parameter' }));

const PerStoryMs = z.object({ mean: Ms, median: Ms, p90: Ms, max: Ms });
export type PerStoryMs = z.infer<typeof PerStoryMs>;

/** The platform a capture is for (ADR 0036); manifests written before web capture are `ios`. */
export const CapturePlatform = Platform;
export type CapturePlatform = Platform;

const Viewport = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

const Summary = z.object({
  platform: CapturePlatform.default('ios'),
  /** What keeps the build apart from the platform's others; null when the run did not say. */
  target: BuildTarget.nullable().default(null),
  /**
   * `udid` is the simulator's, or the serial of an Android emulator (null for web); `appearance` the light or dark mode it was pinned
   * to (null in older manifests); `name` the simulator's, or the browser and version of a web
   * capture; `runtime` the system it ran on. The last two are null when the CLI did not record them.
   */
  device: z.object({
    udid: z.string().nullable(),
    appearance: Appearance.nullable().default(null),
    name: z.string().nullable().default(null),
    runtime: BuildRuntime.nullable().default(null),
  }),
  /** The app captured on a simulator; null for web. */
  app: z.object({ bundleId: z.string(), path: z.string().nullable() }).nullable(),
  /** The Storybook directory or URL a web capture opened; null for native. */
  storybook: z.string().nullable().default(null),
  viewport: Viewport.nullable().default(null),
  /** Device pixels per point, or per CSS pixel for web; null when the CLI does not know it. */
  pixelRatio: z.number().positive().nullable().default(null),
  settleMs: Ms,
  stabilityGapMs: Ms,
  storyCount: z.number().int().nonnegative(),
  captured: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  /** Stories as `id`, or `id@mode` for a mode's variant, like `duplicateHashes`. */
  unstable: z.array(z.string()),
  blank: z.array(z.string()),
  /** Stories left out on purpose, and why. Absent, or the ids alone, in older manifests. */
  skipped: z.array(z.union([SkippedStory, SkippedId])).default([]),
  /** Why no story of the app can be captured below the fold (ADR 0071); null when they can. */
  notMeasured: z.string().nullable().default(null),
  /** The build that keeps the images of the `unaffected` stories (ADR 0064). */
  baselineBuildId: z.string().min(1).nullable().default(null),
  /** Whether `modulesFileName` holds what the stories were bundled from. */
  hasModules: z.boolean().default(false),
  /** Groups of story ids whose captures are byte-identical (plan.md 5.1 capture hygiene). */
  duplicateHashes: z.array(z.array(z.string())),
  startedAt: z.iso.datetime(),
  durationMs: Ms,
  perStoryMs: PerStoryMs.nullable(),
});

/** `manifest.json` written by `targus capture`, read by `targus compare`. */
export const CaptureManifest = z.object({
  version: z.literal(1),
  summary: Summary,
  stories: z.array(StoryRecord),
  /** `CaptureReport.details`; absent in older manifests. A capture is worth publishing without. */
  details: BuildStories.optional().catch(undefined),
});
export type CaptureManifest = z.infer<typeof CaptureManifest>;

export const manifestFileName = 'manifest.json';
/** Beside the manifest: the gzipped module list of the app or the Storybook (ADR 0064). */
export const modulesFileName = 'modules.json.gz';

/** A capture on an iOS simulator or an Android emulator: the device and app. */
export interface NativeRunInfo {
  readonly platform: 'ios' | 'android';
  /** Null when every story was left out, so that no simulator was started. */
  readonly udid: string | null;
  /** The simulator's name and system; null when simctl did not say. */
  readonly name?: string | null;
  readonly runtime?: string | null;
  /** Device pixels per point; null when the device type does not say. */
  readonly pixelRatio?: number | null;
  readonly appearance: Appearance;
  readonly bundleId: string;
  readonly appPath: string | null;
}

/** A web capture: the browser, the Storybook it opened and how it rendered (ADR 0037). */
export interface WebRunInfo {
  readonly platform: 'web';
  readonly browser: string;
  /** The operating system the browser ran on. */
  readonly runtime?: string | null;
  readonly storybook: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly pixelRatio: number;
}

/** Facts about the run that the capture loop itself does not know. */
export type CaptureRunInfo = (NativeRunInfo | WebRunInfo) & {
  readonly target?: string;
  readonly settleMs: number;
  readonly stabilityGapMs: number;
  readonly notMeasured?: string | null;
  readonly baselineBuildId?: string | null;
  readonly modules?: SourceModules | null;
};

type Target = Pick<
  z.infer<typeof Summary>,
  'platform' | 'device' | 'app' | 'storybook' | 'viewport' | 'pixelRatio'
>;

function targetOf(run: CaptureRunInfo): Target {
  if (run.platform === 'web') {
    return {
      platform: 'web',
      device: { udid: null, appearance: null, name: run.browser, runtime: run.runtime ?? null },
      app: null,
      storybook: run.storybook,
      viewport: run.viewport,
      pixelRatio: run.pixelRatio,
    };
  }
  return {
    platform: run.platform,
    device: {
      udid: run.udid,
      appearance: run.appearance,
      name: run.name ?? null,
      runtime: run.runtime ?? null,
    },
    app: { bundleId: run.bundleId, path: run.appPath },
    storybook: null,
    viewport: null,
    pixelRatio: run.pixelRatio ?? null,
  };
}

/** `<id>.png`, or `<id>@<mode>.png` for a mode's variant. */
export function pngFileName(storyId: string, variant: string = defaultVariant): string {
  return `${fileStem(variantLabel(storyId, variant))}.png`;
}

function labelOf(story: Pick<CaptureResult, 'id' | 'variant'>): string {
  return variantLabel(story.id, story.variant);
}

/** Mean, median, p90 and max of the capture times of the stories that produced a PNG. */
export function perStoryStats(times: readonly number[]): PerStoryMs | null {
  if (times.length === 0) return null;
  const sorted = [...times].sort((a, b) => a - b);
  const at = (fraction: number): number =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0;
  return {
    mean: Math.round(sorted.reduce((sum, ms) => sum + ms, 0) / sorted.length),
    median: at(0.5),
    p90: at(0.9),
    max: at(1),
  };
}

function duplicateGroups(stories: readonly CaptureResult[]): string[][] {
  const byHash = new Map<string, string[]>();
  for (const story of stories) {
    if (story.hash === null) continue;
    byHash.set(story.hash, [...(byHash.get(story.hash) ?? []), labelOf(story)]);
  }
  return [...byHash.values()].filter((ids) => ids.length > 1);
}

function toRecord(result: CaptureResult): StoryRecord {
  const { png, clipped = null, ...rest } = result;
  const file = png === null ? null : pngFileName(result.id, result.variant);
  return { ...rest, clipped, file };
}

/** Build the manifest for a capture report. Pure; `writeCaptureOutput` does the I/O. */
export function buildManifest(report: CaptureReport, run: CaptureRunInfo): CaptureManifest {
  const captured = report.stories.filter((story) => story.png !== null);
  return {
    version: 1,
    summary: {
      ...targetOf(run),
      target: run.target ?? null,
      settleMs: run.settleMs,
      stabilityGapMs: run.stabilityGapMs,
      storyCount: report.stories.length,
      captured: captured.length,
      failed: report.stories.filter((story) => story.error !== null).length,
      unstable: captured.filter((story) => !story.stable).map(labelOf),
      blank: captured.filter((story) => story.blank === true).map(labelOf),
      skipped: [...report.skipped],
      notMeasured: run.notMeasured ?? null,
      baselineBuildId: run.baselineBuildId ?? null,
      hasModules: run.modules != null,
      duplicateHashes: duplicateGroups(captured),
      startedAt: report.startedAt,
      durationMs: report.durationMs,
      perStoryMs: perStoryStats(captured.map((story) => story.captureMs)),
    },
    stories: report.stories.map(toRecord),
    ...(report.details === undefined ? {} : { details: report.details }),
  };
}

/** Write a PNG for every captured story and variant plus `manifest.json` into `dir`. */
export async function writeCaptureOutput(
  dir: string,
  report: CaptureReport,
  run: CaptureRunInfo,
): Promise<CaptureManifest> {
  const manifest = buildManifest(report, run);
  await mkdir(dir, { recursive: true });
  for (const story of report.stories) {
    if (story.png === null) continue;
    await writeFile(path.join(dir, pngFileName(story.id, story.variant)), story.png);
  }
  if (run.modules != null) {
    const skippedStories = report.skipped
      .filter(({ reason }) => reason === 'parameter')
      .map(({ storyId }) => storyId);
    const packed = packModules({ ...run.modules, skippedStories });
    await writeFile(path.join(dir, modulesFileName), packed);
  }
  await writeFile(path.join(dir, manifestFileName), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function parseJson(text: string, file: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new TargusError('bad_request', `${file} is not valid JSON: is it a targus capture?`, {
      cause: error,
    });
  }
}

/**
 * Forget the capture that an earlier run left in `dir`: if this one fails, publishing the directory
 * would otherwise show old images for a new commit.
 */
export async function clearCapture(dir: string): Promise<void> {
  await rm(path.join(dir, manifestFileName), { force: true });
}

/** Whether `dir` is a capture, whatever is in its manifest. */
export async function hasCaptureManifest(dir: string): Promise<boolean> {
  return access(path.join(dir, manifestFileName)).then(
    () => true,
    () => false,
  );
}

/** Read and validate `dir/manifest.json`; a bad one is a `bad_request` naming the file. */
export async function readCaptureManifest(dir: string): Promise<CaptureManifest> {
  const file = path.join(dir, manifestFileName);
  const text = await readFile(file, 'utf8').catch((error: unknown) => {
    if ((error as { code?: unknown }).code !== 'ENOENT') throw error;
    const message = `no ${manifestFileName} in ${dir}: pass a directory \`targus capture\` wrote`;
    throw new TargusError('bad_request', message);
  });
  const parsed = CaptureManifest.safeParse(parseJson(text, file));
  if (!parsed.success) {
    const issues = summarizeIssues(parsed.error.issues);
    throw new TargusError('bad_request', `invalid ${manifestFileName} in ${dir}:\n${issues}`);
  }
  return parsed.data;
}
