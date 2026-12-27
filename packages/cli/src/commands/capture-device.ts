import path from 'node:path';

import {
  defaultContentSize,
  homeIndicatorRegions,
  isBlankScreen,
  movingRegions,
  TargusError,
  type SkippedStory,
  type StoryIndexEntry,
} from '@targus/core';

import {
  isIpad,
  screenScale,
  typeId,
  type SimulatorFacts,
} from '../adapters/simulators.adapter.ts';
import { statusBarTime } from '../adapters/status-bar-time.adapter.ts';
import { defaultAppPollMs, whileAppRuns } from '../capture/app-watch.ts';
import {
  captureStories,
  type CaptureProgress,
  type CaptureReport,
} from '../capture/capture-stories.ts';
import { elapsedMs } from '../capture/capture-story.ts';
import { compareWithCore } from '../capture/compare-images.ts';
import { DeviceApp } from '../capture/device-app.ts';
import { emptyCaptureMessage, isEmptyCapture } from '../capture/empty-capture.ts';
import { inParallel } from '../capture/in-parallel.ts';
import { writeCaptureOutput, type CaptureRunInfo } from '../capture/manifest.ts';
import { sha256Hex } from '../capture/png.ts';
import { selectStories, type SelectedStories } from '../capture/select-stories.ts';
import { mergeDetails } from '../capture/story-details.ts';
import { storyGroups } from '../capture/story-groups.ts';
import { modulesInfo } from '../only-changed/capture-modules.ts';
import { findAppModules } from '../only-changed/find-app-modules.ts';
import { plural } from '../run/run-exit.ts';
import type { CaptureCommandDeps, CaptureCommandOptions } from './capture-deps.ts';
import {
  decoratorWarning,
  formatCaptureSummary,
  notCaptured,
  progressLine,
} from './capture-output.ts';
import type { SimulatorPool, Station } from './simulator-pool.ts';

/** How many stories make another simulator worth its start. */
export const storiesPerSimulator = 40;

/** One device to capture, whose app was checked. */
export interface DeviceOptions extends CaptureCommandOptions {
  readonly bundleId: string;
}

/** How many stories the device's simulators have finished together. */
class Progress {
  private readonly places = new Map<string, number>();

  constructor(readonly total: number) {}

  get done(): number {
    return this.places.size;
  }

  /** The same story reports once for each of its variants. */
  place({ result }: CaptureProgress): number {
    const place = this.places.get(result.id) ?? this.places.size;
    this.places.set(result.id, place);
    return place;
  }
}

/** A simulator while it captures, with the app on it. */
interface Worker extends Station {
  readonly app: DeviceApp;
}

interface Selection extends SelectedStories {
  readonly index: readonly StoryIndexEntry[];
}

const sameStories = (a: readonly StoryIndexEntry[], b: readonly StoryIndexEntry[]): boolean => {
  const ids = new Set(a.map(({ id }) => id));
  return a.length === b.length && b.every(({ id }) => ids.has(id));
};

/**
 * One device of a run, on one simulator or several that share its stories (ADR 0069). `start` has
 * every simulator ready with its app connected; `capture` then drives the stories.
 */
export class DeviceCapture {
  readonly stations: Station[] = [];
  private facts: SimulatorFacts | null = null;
  private bundled: Pick<CaptureRunInfo, 'modules' | 'baselineBuildId'> = {};
  private selection: Selection = { index: [], stories: [], skipped: [] };
  /** Why no story can be captured below the fold, as far as that was said. */
  private readonly notMeasured = new Set<string>();

  constructor(
    private readonly options: DeviceOptions,
    private readonly pool: SimulatorPool,
    private readonly deps: CaptureCommandDeps,
    private readonly stop: AbortSignal,
  ) {}

  /** Start the first simulator, and as many more, up to `simulators`, as the stories are worth. */
  async start(simulators: number): Promise<void> {
    this.facts = await this.describe();
    this.selection = await this.select();
    const { stories } = this.selection;
    const wanted = Math.min(simulators, Math.ceil(stories.length / storiesPerSimulator));
    for (let count = 2; count <= wanted; count += 1) await this.openExtra(count);
    if (simulators > 1 && this.stations.length > 0) this.deps.log(this.describeShare(wanted));
  }

  /** What `--simulators` came to for this device. */
  private describeShare(wanted: number): string {
    const stories = plural(this.selection.stories.length, 'story', 'stories');
    const { length } = this.stations;
    if (wanted > 1) return `sharing ${stories} over ${plural(length, 'simulator', 'simulators')}`;
    return `${stories}: one simulator is enough (one for every ${storiesPerSimulator})`;
  }

  /** What to capture. When a change can affect no story, that is known without a simulator. */
  private async select(): Promise<Selection> {
    const { options, deps, facts } = this;
    const found = await findAppModules(options, path.resolve(options.app), facts, deps.exec);
    const choice = await options.choose?.(found);
    this.bundled = modulesInfo(found, choice);
    const allLeftOut: readonly SkippedStory[] | null = choice?.allLeftOut ?? null;
    if (allLeftOut !== null) {
      deps.log('no story to capture, so the simulator is not started');
      return { index: [], stories: [], skipped: allLeftOut };
    }
    const index = await this.open(1);
    const leaveOut = choice === undefined ? {} : { leaveOut: choice.leaveOut };
    return { index, ...selectStories(index, { ...options, ...leaveOut }) };
  }

  /** Capture every selected story and write the output directory. */
  async capture(): Promise<void> {
    const { options, deps } = this;
    await this.dropLost();
    const report = await this.shareStories();
    const [first] = this.stations;
    const info = this.runInfo(first?.udid ?? null);
    const manifest = await writeCaptureOutput(path.resolve(options.out), report, info);
    for (const line of formatCaptureSummary(manifest)) deps.log(line);
    if (isEmptyCapture(report)) deps.log(`warning: ${emptyCaptureMessage(report)}`);
    if (first === undefined) return;
    for (const line of decoratorWarning(first.channel, manifest)) deps.log(line);
  }

  /** What the manifest says of the device and the app. */
  private runInfo(udid: string | null): CaptureRunInfo {
    const { options } = this;
    return {
      ...{ platform: 'ios', udid, name: null, runtime: null, pixelRatio: null },
      ...this.facts,
      ...(options.target === undefined ? {} : { target: options.target }),
      appearance: options.appearance,
      bundleId: options.bundleId,
      appPath: path.resolve(options.app),
      settleMs: options.settle,
      stabilityGapMs: options.stabilityGap,
      ...this.bundled,
    };
  }

  async close(): Promise<void> {
    await Promise.all(this.stations.map((station) => station.close()));
  }

  private async describe(): Promise<SimulatorFacts | null> {
    const { simulator } = this.options;
    const { exec, describeSimulator } = this.deps;
    if ('udid' in simulator) return describeSimulator(simulator.udid, exec);
    const { type, runtime } = simulator;
    const pixelRatio = await screenScale(type, exec);
    const facts = { name: type.name, runtime: runtime.name, deviceType: typeId(type.identifier) };
    return { ...facts, pixelRatio, isIpad: isIpad(type) };
  }

  /** Take a simulator, install and launch the app, and answer the stories the app has. */
  private async open(count: number): Promise<readonly StoryIndexEntry[]> {
    const station = await this.pool.take(this.options, count, this.deps.log);
    this.stations.push(station);
    await this.prepare(station);
    return whileAppRuns(this.appOf(station), 'before any story was captured', () =>
      station.channel.getIndex(),
    );
  }

  /** One more simulator is only a help: whatever is wrong with it, the others do its share. */
  private async openExtra(count: number): Promise<void> {
    const opened = this.stations.length;
    try {
      if (sameStories(this.selection.index, await this.open(count))) return;
      this.deps.log(`warning: simulator #${count} has other stories, so it is not used`);
    } catch (error) {
      this.stop.throwIfAborted();
      const why = error instanceof Error ? error.message : String(error);
      this.deps.log(`warning: simulator #${count} is not used: ${why}`);
    }
    await Promise.all(this.stations.splice(opened).map((station) => station.close()));
  }

  /** Give back the extra simulators whose app has gone while others were still starting. */
  private async dropLost(): Promise<void> {
    for (const station of this.stations.slice(1)) {
      const { driver, name } = station;
      if (await driver.isAppRunning(this.options.bundleId).catch(() => false)) continue;
      this.deps.log(`warning: simulator ${name} is not used: its app has gone`);
      this.stations.splice(this.stations.indexOf(station), 1);
      await station.close();
    }
  }

  /**
   * Boot, then pin everything the system draws or decides for the app: notices, movement,
   * appearance, text size and status bar. The appearance is set before launch, so the app starts in
   * it with no cross-fade.
   */
  private async prepare({ driver, name }: Station): Promise<void> {
    const { app, bundleId, appearance } = this.options;
    const appPath = path.resolve(app);
    this.deps.log(`installing ${appPath} (${bundleId}) on ${name} in ${appearance} mode`);
    await driver.boot();
    await driver.silenceSystemNotices();
    await driver.reduceMotion();
    await driver.setAppearance(appearance);
    await driver.setContentSize(defaultContentSize);
    const time = statusBarTime(this.facts?.isIpad ?? false);
    await driver.setStatusBar({ time, batteryLevel: 100, cellularBars: 4 });
    await driver.install(appPath);
    // The app's bundle already enables the channel (`enableWebsockets` in its Storybook entry).
    await driver.launch(bundleId, {});
  }

  private appOf({ driver, channel }: Station) {
    const { appPollMs: pollMs = defaultAppPollMs, log } = this.deps;
    return { driver, channel, bundleId: this.options.bundleId, pollMs, log };
  }

  /**
   * Give the stories, a component at a time, to whichever simulator is free. An app that no longer
   * starts, or that every story ends, ends the capture on all of them (ADR 0021, ADR 0065).
   */
  private async shareStories(): Promise<CaptureReport> {
    const { clock } = this.deps;
    const { stories, skipped } = this.selection;
    const startedAt = clock.now();
    const progress = new Progress(stories.length);
    const failed = new AbortController();
    const signal = AbortSignal.any([this.stop, failed.signal]);
    const workers = this.stations.map((station) => ({
      ...station,
      app: new DeviceApp(this.appOf(station)),
    }));
    const parts = await inParallel(storyGroups(stories), workers, (group, worker) =>
      this.captureGroup(group, worker, { progress, signal }),
    ).finally(() => {
      failed.abort();
    });
    if (progress.done !== stories.length) {
      throw new TargusError(
        'internal',
        `only ${progress.done} of ${stories.length} stories were captured`,
      );
    }
    return {
      stories: parts.flatMap((part) => part.stories),
      skipped: [...skipped, ...parts.flatMap((part) => part.skipped)],
      details: mergeDetails(parts.map(({ details }) => details)),
      startedAt: startedAt.toISOString(),
      durationMs: elapsedMs(clock, startedAt),
    };
  }

  private captureGroup(
    stories: readonly StoryIndexEntry[],
    { channel, driver, app }: Worker,
    { progress, signal }: { readonly progress: Progress; readonly signal: AbortSignal },
  ): Promise<CaptureReport> {
    const { options, deps } = this;
    return captureStories({
      stories,
      channel,
      driver,
      device: {
        driver,
        app,
        appearance: options.appearance,
        appearances: options.appearances,
        contentSizes: options.contentSizes,
      },
      options: {
        settleMs: options.settle,
        stabilityGapMs: options.stabilityGap,
        renderTimeoutMs: options.renderTimeout,
        maxAttempts: options.attempts,
      },
      clock: deps.clock,
      sleep: deps.sleep,
      hash: sha256Hex,
      compareImages: compareWithCore,
      systemRegions: homeIndicatorRegions,
      movingRegions,
      isBlank: isBlankScreen,
      signal,
      onProgress: (event) => {
        deps.log(progressLine({ ...event, index: progress.place(event), total: progress.total }));
      },
      onNotMeasured: (reason) => {
        if (!this.notMeasured.has(reason)) deps.log(notCaptured(reason));
        this.notMeasured.add(reason);
      },
    });
  }
}
