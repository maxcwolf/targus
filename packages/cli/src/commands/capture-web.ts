import { arch, type as systemType } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import type { Clock } from '@targus/core';

import {
  launchChromium,
  type BrowserSession,
  type ChromiumOptions,
} from '../adapters/chromium.adapter.ts';
import { serveDirectory, type StaticServer } from '../adapters/static-server.adapter.ts';
import { systemClock } from '../adapters/system-clock.adapter.ts';
import { checkStorybook, isStorybookUrl } from '../capture/storybook-dir.ts';
import { emptyCaptureMessage, isEmptyCapture } from '../capture/empty-capture.ts';
import { writeCaptureOutput, type CaptureManifest } from '../capture/manifest.ts';
import { systemVersion } from '../capture/system-version.ts';
import { modulesInfo, withCaptureFacts } from '../only-changed/capture-modules.ts';
import type { ChooseStories } from '../only-changed/choose-stories.ts';
import { findOrExplain, type FoundModules } from '../only-changed/module-list.ts';
import { readStorybookModules } from '../only-changed/read-storybook-modules.ts';
import { formatCaptureSummary } from './capture.ts';
import {
  captureWebStories,
  defaultConcurrency,
  type WebStoriesOptions,
} from './capture-web-stories.ts';

export interface WebCaptureOptions extends Omit<WebStoriesOptions, 'concurrency' | 'leaveOut'> {
  /** A built Storybook directory, or the URL of a running one. */
  readonly storybook: string;
  readonly out: string;
  /** `defaultConcurrency` if unset. */
  readonly concurrency?: number;
  /** Given by `targus run --only-changed`: which stories need no capture. */
  readonly choose?: ChooseStories;
}

export interface WebCaptureDeps {
  readonly clock: Clock;
  readonly sleep: (ms: number) => Promise<void>;
  readonly log: (line: string) => void;
  readonly launch: (options: ChromiumOptions) => Promise<BrowserSession>;
  readonly serve: (dir: string) => Promise<StaticServer>;
  /** Fetches `index.json`; the global `fetch` when unset. */
  readonly fetch?: (url: string) => Promise<Response>;
}

export const defaultWebCaptureDeps: WebCaptureDeps = {
  clock: systemClock,
  sleep: (ms) => delay(ms),
  log: (line) => {
    process.stdout.write(`${line}\n`);
  },
  launch: (options) => launchChromium(options),
  serve: async (dir) => {
    await checkStorybook(dir);
    return serveDirectory(dir);
  },
};

const systemNames: Readonly<Record<string, string>> = { Darwin: 'macOS', Windows_NT: 'Windows' };

/** The operating system as people call it. Its fonts are why a capture differs from CI's. */
export function systemName(type = systemType()): string {
  return systemNames[type] ?? type;
}

/** The base URL to open: the URL as given, or a local server for the directory. */
async function openSource(
  storybook: string,
  deps: WebCaptureDeps,
): Promise<{ readonly url: string; readonly server: StaticServer | null }> {
  if (isStorybookUrl(storybook)) return { url: storybook.replace(/\/+$/, ''), server: null };
  const server = await deps.serve(path.resolve(storybook));
  return { url: server.url, server };
}

/** The module list with the browser that shows the Storybook (ADR 0064). */
async function withBrowser(found: FoundModules, options: WebCaptureOptions, browser: string) {
  if (!('modules' in found)) return found;
  const { width, height } = options.viewport;
  return withCaptureFacts(found, options, {
    browser,
    system: `${systemName()} ${await systemVersion()} ${arch()}`,
    viewport: `${width}x${height}`,
    'pixel ratio': String(options.pixelRatio),
  });
}

/**
 * `targus capture --platform web`: open every story of a built Storybook in headless Chromium,
 * screenshot what it drew and write `<out>/<storyId>.png` plus `manifest.json` (ADR 0037).
 */
export async function runWebCapture(
  options: WebCaptureOptions,
  deps: WebCaptureDeps = defaultWebCaptureDeps,
): Promise<CaptureManifest> {
  const outDir = path.resolve(options.out);
  const bundled = await findOrExplain(() => readStorybookModules(options.storybook));
  const source = await openSource(options.storybook, deps);
  let session: BrowserSession | null = null;
  try {
    session = await deps.launch({ pixelRatio: options.pixelRatio });
    const { width, height } = options.viewport;
    const concurrency = options.concurrency ?? defaultConcurrency();
    deps.log(
      `opening ${options.storybook} in ${session.browser} at ${width}x${height}, ` +
        `pixel ratio ${options.pixelRatio}, concurrency ${concurrency}`,
    );
    const found = await withBrowser(bundled, options, session.browser);
    const choice = await options.choose?.(found);
    const report = await captureWebStories({
      ...deps,
      session,
      baseUrl: source.url,
      options: {
        ...options,
        concurrency,
        ...(choice === undefined ? {} : { leaveOut: choice.leaveOut }),
      },
    });
    const manifest = await writeCaptureOutput(outDir, report, {
      platform: 'web',
      browser: session.browser,
      runtime: systemName(),
      storybook: options.storybook,
      viewport: options.viewport,
      pixelRatio: options.pixelRatio,
      settleMs: options.settle,
      stabilityGapMs: options.stabilityGap,
      ...modulesInfo(found, choice),
    });
    for (const line of formatCaptureSummary(manifest)) deps.log(line);
    if (isEmptyCapture(report)) deps.log(`warning: ${emptyCaptureMessage(report)}`);
    return manifest;
  } finally {
    await session?.close();
    await source.server?.close();
  }
}
