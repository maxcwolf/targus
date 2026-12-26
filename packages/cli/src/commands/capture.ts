import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import {
  defaultContentSize,
  homeIndicatorRegions,
  isBlankScreen,
  movingRegions,
  type Appearance,
  type Clock,
  type ContentSize,
  type DeviceDriver,
  type SkippedStory,
  type StorybookChannel,
} from '@targus/core';

import { execFileBuffer, type Exec } from '../adapters/exec.adapter.ts';
import type { SimulatorInfo } from '../adapters/simctl-device-list.ts';
import { SimctlDriver } from '../adapters/simctl.adapter.ts';
import { systemClock } from '../adapters/system-clock.adapter.ts';
import {
  WsStorybookChannel,
  type WsStorybookChannelOptions,
} from '../adapters/ws-channel.adapter.ts';
import { checkAppBundle } from '../capture/app-bundle.ts';
import { defaultAppPollMs, whileAppRuns } from '../capture/app-watch.ts';
import {
  captureStories,
  type CaptureProgress,
  type CaptureReport,
} from '../capture/capture-stories.ts';
import { compareWithCore } from '../capture/compare-images.ts';
import { emptyCaptureMessage } from '../capture/empty-capture.ts';
import { interruptible, type SignalSource } from '../capture/interrupt.ts';
import { writeCaptureOutput, type CaptureManifest } from '../capture/manifest.ts';
import { sha256Hex } from '../capture/png.ts';
import { variantLabel } from '../capture/variant.ts';

export interface CaptureCommandOptions {
  readonly udid: string;
  readonly app: string;
  readonly out: string;
  /** Light or dark mode, pinned on the simulator before the app launches (ADR 0035). */
  readonly appearance: Appearance;
  /** What a story is also captured in unless it says so itself (ADR 0062). */
  readonly appearances?: readonly Appearance[];
  readonly contentSizes?: readonly ContentSize[];
  readonly bundleId?: string;
  readonly port: number;
  /** Address the channel listens on; only this machine can connect when it is left out. */
  readonly host?: string;
  readonly settle: number;
  readonly stabilityGap: number;
  readonly renderTimeout: number;
  readonly attempts: number;
  readonly connectTimeout: number;
  readonly filter?: string;
  readonly limit?: number;
}

/** Where the channel listens, and how long it waits for the app. */
type ChannelOptions = Pick<WsStorybookChannelOptions, 'port' | 'host' | 'connectTimeoutMs'>;

export interface CaptureCommandDeps {
  readonly exec: Exec;
  readonly clock: Clock;
  readonly sleep: (ms: number) => Promise<void>;
  readonly log: (line: string) => void;
  readonly openChannel: (options: ChannelOptions) => Promise<StorybookChannel>;
  readonly createDriver: (udid: string, exec: Exec) => DeviceDriver;
  /** The simulator's name and system for the manifest; null when simctl does not say. */
  readonly describeSimulator: (udid: string, exec: Exec) => Promise<SimulatorInfo | null>;
  /** How often the app process is checked during a capture; `defaultAppPollMs` if unset. */
  readonly appPollMs?: number;
  /** Where Ctrl-C and a cancelled CI job are heard of; this process if unset. */
  readonly signals?: SignalSource;
}

export const defaultCaptureDeps: CaptureCommandDeps = {
  exec: execFileBuffer,
  clock: systemClock,
  sleep: (ms) => delay(ms),
  log: (line) => {
    process.stdout.write(`${line}\n`);
  },
  openChannel: (options) => WsStorybookChannel.listen(options),
  createDriver: (udid, exec) => new SimctlDriver({ udid, exec }),
  // Only a label: a list that cannot be read must not stop the capture.
  describeSimulator: (udid, exec) => new SimctlDriver({ udid, exec }).describe().catch(() => null),
};

export function progressLine({ index, total, result, skipped }: CaptureProgress): string {
  const position = `${index + 1}/${total} ${variantLabel(result.id, result.variant)}`;
  if (skipped) return `${position} SKIPPED (by its parameters)`;
  if (result.error !== null) return `${position} ERROR ${result.error.slice(0, 160)}`;
  const unstable = result.stable ? '' : ` UNSTABLE after ${result.attempts} attempts`;
  return `${position} render=${result.renderMs}ms total=${result.captureMs}ms${unstable}`;
}

/** Human summary printed after a capture: counts, failures, unstable ids and timings. */
export function formatCaptureSummary(manifest: CaptureManifest): string[] {
  const { summary } = manifest;
  const lines = [
    `captured ${summary.captured}/${summary.storyCount} snapshots in ${(summary.durationMs / 1000).toFixed(1)}s`,
    `failed: ${summary.failed}`,
    `unstable (${summary.unstable.length}): ${summary.unstable.join(', ') || 'none'}`,
  ];
  if (summary.blank.length > 0)
    lines.push(`blank (${summary.blank.length}): ${summary.blank.join(', ')}`);
  // Only a hint: two stories may well look the same.
  if (summary.duplicateHashes.length > 0) {
    const groups = summary.duplicateHashes.map((ids) => ids.join(' = '));
    lines.push(`identical images (${groups.length}): ${groups.join('; ')}`);
  }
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

/** The stories their parameters skip, by name, and how many a flag left out. */
export function skippedLines(skipped: readonly SkippedStory[]): string[] {
  const own = skipped.filter(({ reason }) => reason === 'parameter');
  const rest = skipped.length - own.length;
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
function lacksDecorator(channel: StorybookChannel, manifest: CaptureManifest): boolean {
  return channel.decorated === false && manifest.summary.captured > 0;
}

interface DeviceSetup {
  readonly appPath: string;
  readonly bundleId: string;
  readonly appearance: Appearance;
}

/**
 * Boot, then pin everything the system draws or decides for the app: notices, movement,
 * appearance, text size and status bar. The appearance is set before launch, so the app starts in
 * it with no cross-fade.
 */
async function prepareDevice(
  driver: DeviceDriver,
  { appPath, bundleId, appearance }: DeviceSetup,
): Promise<void> {
  await driver.boot();
  await driver.silenceSystemNotices();
  await driver.reduceMotion();
  await driver.setAppearance(appearance);
  await driver.setContentSize(defaultContentSize);
  await driver.setStatusBar({ time: '9:41', batteryLevel: 100, cellularBars: 4 });
  await driver.install(appPath);
  // The app's bundle already enables the channel (EXPO_PUBLIC_TARGUS at bundle time).
  await driver.launch(bundleId, {});
}

interface CaptureRun {
  readonly options: CaptureCommandOptions;
  readonly deps: CaptureCommandDeps;
  readonly driver: DeviceDriver;
  readonly channel: StorybookChannel;
  readonly bundleId: string;
  /** Aborted when the capture is to stop before it is done. */
  readonly stop: AbortSignal;
}

/**
 * Drive every story while watching the app: a crash at launch or mid-run stops the capture at
 * once with an `AppExitedError`, and nothing is written (ADR 0021).
 */
function captureWhileAppRuns(run: CaptureRun): Promise<CaptureReport> {
  const { options, deps, driver, channel, bundleId, stop } = run;
  const pollMs = deps.appPollMs ?? defaultAppPollMs;
  return whileAppRuns({ driver, channel, bundleId, pollMs }, ({ signal, onProgress }) =>
    captureStories({
      channel,
      driver,
      device: {
        driver,
        appearance: options.appearance,
        appearances: options.appearances,
        contentSizes: options.contentSizes,
        launch: () => {
          deps.log('starting the app again, to close the native dialog the last story opened');
          return driver.launch(bundleId, {});
        },
      },
      options: {
        settleMs: options.settle,
        stabilityGapMs: options.stabilityGap,
        renderTimeoutMs: options.renderTimeout,
        maxAttempts: options.attempts,
        ...(options.filter === undefined ? {} : { filter: options.filter }),
        ...(options.limit === undefined ? {} : { limit: options.limit }),
      },
      clock: deps.clock,
      sleep: deps.sleep,
      hash: sha256Hex,
      compareImages: compareWithCore,
      systemRegions: homeIndicatorRegions,
      movingRegions,
      isBlank: isBlankScreen,
      signal: AbortSignal.any([signal, stop]),
      onProgress: (progress) => {
        onProgress(progress);
        deps.log(progressLine(progress));
      },
    }),
  );
}

/** Everything between the first and the last touch of the simulator, and the output. */
async function captureApp(run: CaptureRun, appPath: string): Promise<CaptureManifest> {
  const { options, deps, driver, channel, bundleId } = run;
  const { udid, appearance } = options;
  deps.log(`installing ${appPath} (${bundleId}) on ${udid} in ${appearance} mode`);
  await prepareDevice(driver, { appPath, bundleId, appearance });
  const report = await captureWhileAppRuns(run);
  const manifest = await writeCaptureOutput(path.resolve(options.out), report, {
    platform: 'ios',
    udid,
    ...(await deps.describeSimulator(udid, deps.exec)),
    appearance,
    bundleId,
    appPath,
    settleMs: options.settle,
    stabilityGapMs: options.stabilityGap,
  });
  for (const line of formatCaptureSummary(manifest)) deps.log(line);
  if (manifest.stories.length === 0) deps.log(`warning: ${emptyCaptureMessage(report)}`);
  if (lacksDecorator(channel, manifest)) deps.log(noDecoratorWarning);
  return manifest;
}

/**
 * `targus capture`: boot the simulator, install and launch the app, drive every story over the
 * channel and write `<out>/<storyId>.png` plus `manifest.json`. The simulator is then put back as
 * it was, also after a failure or Ctrl-C.
 */
export async function runCapture(
  options: CaptureCommandOptions,
  deps: CaptureCommandDeps = defaultCaptureDeps,
): Promise<CaptureManifest> {
  const appPath = path.resolve(options.app);
  const bundleId = await checkAppBundle(options.app, {
    exec: deps.exec,
    bundleId: options.bundleId,
  });
  const driver = deps.createDriver(options.udid, deps.exec);
  // Listen before launching so the app finds the server on its first connection attempt.
  const channel = await deps.openChannel({
    port: options.port,
    host: options.host,
    connectTimeoutMs: options.connectTimeout,
  });
  return interruptible({
    ...(deps.signals === undefined ? {} : { signals: deps.signals }),
    onStop: () => {
      deps.log('stopping: putting the simulator back as it was (press Ctrl-C again to stop now)');
    },
    cleanUp: () => Promise.allSettled([channel.close(), driver.restore()]),
    work: (stop) => captureApp({ options, deps, driver, channel, bundleId, stop }, appPath),
  });
}
