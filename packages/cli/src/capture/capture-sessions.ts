import type { StoryIndexEntry } from '@targus/core';

import { failRepeated, type CaptureResult } from './capture-result.ts';
import {
  captureStories,
  type CaptureProgress,
  type CaptureReport,
  type CaptureStoriesInput,
} from './capture-stories.ts';
import { elapsedMs, type CaptureDevice } from './capture-story.ts';
import type { DeferredVariant } from './device-session.ts';
import { variantName, type DeviceSettings } from './device-variants.ts';
import { defaultVariant, variantLabel } from './variant.ts';

const settingsKey = ({ appearance, contentSize }: DeviceSettings): string =>
  `${appearance} ${contentSize}`;

/** Collects what the first session leaves, once each: a story may be captured twice in it. */
export class DeferredVariants {
  private readonly byKey = new Map<string, DeferredVariant>();

  readonly defer = (variant: DeferredVariant): void => {
    const { story, mode, settings } = variant;
    this.byKey.set(JSON.stringify([story.id, mode?.name, settingsKey(settings)]), variant);
  };

  /** Those whose capture in the run's own settings worked; one that failed has no variants. */
  after(first: CaptureReport): DeferredVariant[] {
    const worked = new Set(
      first.stories
        .filter(({ error }) => error === null)
        .map(({ id, variant }) => variantLabel(id, variant)),
    );
    return [...this.byKey.values()].filter((variant) => worked.has(baseLabel(variant)));
  }
}

/** How the capture is called that a variant goes with, in the run's own settings. */
const baseLabel = ({ story, mode }: DeferredVariant): string =>
  variantLabel(story.id, mode?.name ?? defaultVariant);

export interface LaterSessionsInput extends Omit<
  CaptureStoriesInput,
  'stories' | 'onProgress' | 'device'
> {
  readonly device: Omit<CaptureDevice, 'session'>;
  /** `name` is what the session's settings are called in a variant, such as `dark-ax5`. */
  readonly onProgress?: (name: string, progress: CaptureProgress) => void;
}

/** What one session captures: the stories, each once, and the modes of each. */
function contentOf(variants: readonly DeferredVariant[]) {
  const stories = new Map<string, StoryIndexEntry>();
  for (const { story } of variants) stories.set(story.id, story);
  return {
    stories: [...stories.values()],
    modesOf: (storyId: string) =>
      variants.filter(({ story }) => story.id === storyId).map(({ mode }) => mode),
  };
}

/** Start the app with the device in `settings` and capture everything that waits for them. */
async function captureSession(
  input: LaterSessionsInput,
  settings: DeviceSettings,
  variants: readonly DeferredVariant[],
): Promise<readonly CaptureResult[]> {
  const { device, onProgress, options } = input;
  const name = variantName(null, settings, device);
  await device.app.relaunch(`, for ${name}`, async () => {
    await device.driver.setAppearance(settings.appearance);
    await device.driver.setContentSize(settings.contentSize);
  });
  const { stories, modesOf } = contentOf(variants);
  // The first session has applied `filter` and `limit`.
  const { settleMs, stabilityGapMs, renderTimeoutMs, maxAttempts } = options;
  const report = await captureStories({
    ...input,
    stories,
    options: { settleMs, stabilityGapMs, renderTimeoutMs, maxAttempts },
    device: { ...device, session: { kind: 'later', settings, modesOf } },
    onProgress: (progress) => onProgress?.(name, progress),
  });
  return report.stories;
}

type Results = ReadonlyMap<DeferredVariant, CaptureResult>;

/** Each capture of the first session with its variants behind it, in the order iOS has them. */
function merge(
  first: readonly CaptureResult[],
  deferred: readonly DeferredVariant[],
  results: Results,
): CaptureResult[] {
  const stories = new Map<string, CaptureResult[]>();
  for (const result of first) {
    const label = variantLabel(result.id, result.variant);
    const variants = deferred
      .filter((variant) => baseLabel(variant) === label)
      .flatMap((variant) => results.get(variant) ?? []);
    stories.set(result.id, [...(stories.get(result.id) ?? []), result, ...variants]);
  }
  return [...stories.values()].flatMap(failRepeated);
}

/** The variants by the settings they need, in the order in which the stories asked for them. */
function bySettings(deferred: readonly DeferredVariant[]): DeferredVariant[][] {
  const sessions = new Map<string, DeferredVariant[]>();
  for (const variant of deferred) {
    const key = settingsKey(variant.settings);
    sessions.set(key, [...(sessions.get(key) ?? []), variant]);
  }
  return [...sessions.values()];
}

/**
 * Capture what the first session left, in one session for each of the settings (ADR 0072). A story
 * that ends the app fails in that session only; an app that does not start again ends the capture.
 */
export async function captureLaterSessions(
  first: CaptureReport,
  deferred: readonly DeferredVariant[],
  input: LaterSessionsInput,
): Promise<CaptureReport> {
  const started = input.clock.now();
  const results = new Map<DeferredVariant, CaptureResult>();
  for (const variants of bySettings(deferred)) {
    input.signal?.throwIfAborted();
    const [one] = variants;
    if (one === undefined) continue;
    const { settings } = one;
    const captured = await captureSession(input, settings, variants);
    for (const variant of variants) {
      const name = variantName(variant.mode?.name ?? null, settings, input.device);
      const result = captured.find(({ id, variant: of }) => id === variant.story.id && of === name);
      if (result !== undefined) results.set(variant, result);
    }
  }
  return {
    ...first,
    stories: merge(first.stories, deferred, results),
    durationMs: first.durationMs + elapsedMs(input.clock, started),
  };
}
