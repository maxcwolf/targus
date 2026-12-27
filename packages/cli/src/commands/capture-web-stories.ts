import { availableParallelism } from 'node:os';

import {
  isBlankPng,
  movingRegions,
  TargusError,
  type Clock,
  type StoryIndexEntry,
} from '@targus/core';

import type { BrowserSession, Viewport } from '../adapters/chromium.adapter.ts';
import { WebStorybook } from '../adapters/web-storybook.adapter.ts';
import {
  captureStories,
  type CaptureOptions,
  type CaptureReport,
} from '../capture/capture-stories.ts';
import { compareWithCore } from '../capture/compare-images.ts';
import { inParallel } from '../capture/in-parallel.ts';
import { sha256Hex } from '../capture/png.ts';
import { selectStories, type StorySelection } from '../capture/select-stories.ts';
import { mergeDetails } from '../capture/story-details.ts';
import { progressLine } from './capture-output.ts';

/**
 * Half the processors, from 2 to 8. A story mostly waits, but a machine that is too busy to draw
 * in time makes captures unstable.
 */
export function defaultConcurrency(processors = availableParallelism()): number {
  return Math.min(8, Math.max(2, Math.floor(processors / 2)));
}

/** The browser crashed or was closed during a capture. Stops the run at once. */
export class BrowserGoneError extends TargusError {
  override readonly name = 'BrowserGoneError';

  constructor(done: number, total: number) {
    super(
      'internal',
      `the browser crashed or closed with ${done} of ${total} stories done; the partial capture ` +
        'was discarded',
    );
  }
}

/** A capture stops when the preview did not start for this many stories and never has. */
const brokenPreviewLimit = 3;
/** How often a story that is still being captured is named, so a slow run says where it is. */
const slowStoryMs = 15_000;

/** Which stories to capture, and how. */
export interface WebStoriesOptions extends StorySelection {
  readonly viewport: Viewport;
  readonly pixelRatio: number;
  readonly settle: number;
  readonly stabilityGap: number;
  readonly renderTimeout: number;
  readonly attempts: number;
  /** How many stories are captured at once. */
  readonly concurrency: number;
}

export interface WebStoriesInput {
  readonly session: BrowserSession;
  readonly baseUrl: string;
  readonly options: WebStoriesOptions;
  readonly clock: Clock;
  readonly sleep: (ms: number) => Promise<void>;
  readonly log: (line: string) => void;
  readonly fetch?: (url: string) => Promise<Response>;
  /** Aborted when the capture is to stop before it is done. */
  readonly stop?: AbortSignal;
}

/** One capture of a Storybook's stories, several at a time, each worker with its own pages. */
class WebStoriesCapture {
  private readonly controller = new AbortController();
  private readonly signal: AbortSignal;
  private readonly unsupported = new Map<string, Set<string>>();
  private done = 0;
  private total = 0;
  private brokenPreviews = 0;

  constructor(private readonly input: WebStoriesInput) {
    const { signal } = this.controller;
    this.signal = input.stop === undefined ? signal : AbortSignal.any([signal, input.stop]);
  }

  async run(): Promise<CaptureReport> {
    const gone = this.input.session.gone.then(() => {
      throw new BrowserGoneError(this.done, this.total);
    });
    try {
      return await Promise.race([this.captureAll(), gone]);
    } finally {
      this.controller.abort();
    }
  }

  private async captureAll(): Promise<CaptureReport> {
    const { clock, options } = this.input;
    const startedAt = clock.now();
    const index = await this.openStorybook().getIndex();
    const { stories, skipped } = selectStories(index, options);
    this.total = stories.length;
    const workers = Array.from({ length: Math.min(options.concurrency, stories.length) }, () =>
      this.openStorybook(),
    );
    const reports = await inParallel(stories, workers, (story, storybook) =>
      this.captureOne(story, storybook),
    );
    await Promise.all(workers.map((storybook) => storybook.close()));
    this.logUnsupported();
    return {
      stories: reports.flatMap((report) => report.stories),
      skipped: [...skipped, ...reports.flatMap((report) => report.skipped)],
      details: mergeDetails(reports.map((report) => report.details)),
      startedAt: startedAt.toISOString(),
      durationMs: clock.now().getTime() - startedAt.getTime(),
    };
  }

  private openStorybook(): WebStorybook {
    const { session, baseUrl, options, fetch } = this.input;
    return new WebStorybook(session, {
      baseUrl,
      viewport: options.viewport,
      pixelRatio: options.pixelRatio,
      ...(fetch === undefined ? {} : { fetch }),
      onUnsupported: (storyId, keys) => {
        for (const key of keys) {
          this.unsupported.set(key, (this.unsupported.get(key) ?? new Set()).add(storyId));
        }
      },
    });
  }

  private captureOptions(): CaptureOptions {
    const { settle, stabilityGap, renderTimeout, attempts } = this.input.options;
    return {
      settleMs: settle,
      stabilityGapMs: stabilityGap,
      renderTimeoutMs: renderTimeout,
      maxAttempts: attempts,
    };
  }

  private async captureOne(
    story: StoryIndexEntry,
    storybook: WebStorybook,
  ): Promise<CaptureReport> {
    const { clock, sleep, log } = this.input;
    const slow = setInterval(() => {
      log(`still capturing ${story.id}`);
    }, slowStoryMs);
    const report = await captureStories({
      channel: storybook,
      driver: storybook,
      stories: [story],
      options: this.captureOptions(),
      clock,
      sleep,
      hash: sha256Hex,
      compareImages: compareWithCore,
      movingRegions,
      isBlank: isBlankPng,
      signal: this.signal,
      onProgress: (progress) => {
        log(progressLine({ ...progress, index: this.done, total: this.total }));
      },
    }).finally(() => {
      clearInterval(slow);
    });
    this.done += 1;
    this.stopIfPreviewBroken(report, storybook);
    return report;
  }

  /** When the preview starts for no story, every other one would fail the same way, slowly. */
  private stopIfPreviewBroken(report: CaptureReport, storybook: WebStorybook): void {
    if (!storybook.previewBroken) {
      this.brokenPreviews = -Infinity;
      return;
    }
    this.brokenPreviews += 1;
    if (this.brokenPreviews < Math.min(brokenPreviewLimit, this.total)) return;
    const reason = report.stories[0]?.error ?? 'no reason given';
    throw new TargusError(
      'bad_request',
      `the Storybook preview does not start, so no story can be captured: ${reason}`,
    );
  }

  private logUnsupported(): void {
    const keys = [...this.unsupported].sort(([a], [b]) => a.localeCompare(b));
    if (keys.length === 0) return;
    const counts = keys.map(([key, stories]) => `${key} (${stories.size})`);
    this.input.log(
      `warning: targus ignores these parameters.chromatic (number of stories): ${counts.join(', ')}`,
    );
  }
}

/**
 * Capture every story `options` selects, `options.concurrency` at a time. The report lists them in
 * the order of the Storybook's index, whichever was done first.
 */
export function captureWebStories(input: WebStoriesInput): Promise<CaptureReport> {
  return new WebStoriesCapture(input).run();
}
