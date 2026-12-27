import { rm } from 'node:fs/promises';
import path from 'node:path';

import { isBlankPng, isBlankScreen, TargusError, type Clock, type IdGenerator } from '@targus/core';

import { compareWithCore } from '../capture/compare-images.ts';
import { isEmptyCapture } from '../capture/empty-capture.ts';
import { sha256Hex } from '../capture/png.ts';
import { chooserFor } from '../only-changed/choose-for-target.ts';
import type {
  ChooseStories,
  OnlyChanged,
  OnlyChangedReport,
} from '../only-changed/choose-stories.ts';
import type { BranchContext } from '../run/ci-context.ts';
import { loadCapture } from '../run/load-capture.ts';
import { noDeviceName, type PreparedTarget } from '../run/prepare-target.ts';
import { runBuild, type RunBuildOutput, type RunGitInfo } from '../run/run-build.ts';
import { formatRunSummary } from '../run/run-summary.ts';
import {
  checkCapturePlatform,
  iosCaptureSettings,
  webCaptureSettings,
  type IosTarget,
  type RunTarget,
  type WebTarget,
} from '../run/run-targets.ts';
import type { TargusApi } from '../run/targus-api.ts';
import { cliVersion } from '../version.ts';
import type { CaptureCommandOptions } from './capture.ts';
import type { WebCaptureOptions } from './capture-web.ts';

/** The capture tuning flags; the device and Storybook come from the targets (ADR 0038). */
export interface CaptureFlags extends Omit<
  CaptureCommandOptions,
  'udid' | 'app' | 'out' | 'appearance' | 'choose'
> {
  /** Where the capture is written; a fresh temp directory by default, per platform. */
  readonly out?: string;
}

export interface CaptureTargetDeps {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly log: (line: string) => void;
  readonly capture: (options: CaptureCommandOptions) => Promise<unknown>;
  readonly captureWeb: (options: WebCaptureOptions) => Promise<unknown>;
  readonly makeTempDir: () => Promise<string>;
}

/** What the targets of one run have in common. */
export interface RunShared {
  readonly options: CaptureFlags;
  readonly deps: CaptureTargetDeps;
  readonly api: TargusApi;
  readonly git: RunGitInfo;
  readonly ci: BranchContext;
  /** The build accepts its own changes. */
  readonly autoAccept: boolean;
  readonly onlyChanged: OnlyChanged;
  /** More than one platform: each capture goes to its own subdirectory of `--out`. */
  readonly several: boolean;
}

function captureFlags(options: CaptureFlags) {
  const { settle, stabilityGap, renderTimeout, attempts, filter, limit } = options;
  return {
    ...{ settle, stabilityGap, renderTimeout, attempts },
    ...(filter === undefined ? {} : { filter }),
    ...(limit === undefined ? {} : { limit }),
  };
}

/** Capture the target into `dir`. */
async function captureInto(
  dir: string,
  target: IosTarget | WebTarget,
  { bundleId }: PreparedTarget,
  { options, deps }: RunShared,
  choose: ChooseStories | undefined,
): Promise<void> {
  const flags = { ...captureFlags(options), ...(choose === undefined ? {} : { choose }) };
  if (target.kind === 'web') {
    await deps.captureWeb({ ...flags, ...webCaptureSettings(target), out: dir });
    return;
  }
  await deps.capture({
    ...flags,
    ...iosCaptureSettings(target),
    out: dir,
    port: options.port,
    ...(options.host === undefined ? {} : { host: options.host }),
    connectTimeout: options.connectTimeout,
    ...(bundleId === undefined ? {} : { bundleId }),
  });
}

const discard = (dir: string): Promise<void> => rm(dir, { recursive: true, force: true });

/** How to publish the capture in `dir` when the server, or the way to it, let the run down. */
function howToPublish(dir: string, { deviceName, buildTarget }: RunTarget): string {
  const names = [
    ...(deviceName === undefined ? [] : [` --device-name "${deviceName}"`]),
    ...(buildTarget === undefined ? [] : [` --target "${buildTarget}"`]),
  ];
  return (
    'the capture is complete; to publish it without capturing again: ' +
    `targus run --from-capture "${dir}"${names.join('')}`
  );
}

/** The capture directory: a `--from-capture` one as given, or a fresh capture of the target. */
async function captureDir(
  prepared: PreparedTarget,
  out: string | undefined,
  shared: RunShared,
  choose: ChooseStories | undefined,
): Promise<string> {
  const { target } = prepared;
  if (target.kind === 'dir') return path.resolve(target.dir);
  const dir = out ?? (await shared.deps.makeTempDir());
  try {
    await captureInto(dir, target, prepared, shared, choose);
  } catch (error) {
    // A capture that failed or was stopped has nothing in it, and nobody knows of this directory.
    if (out === undefined) await discard(dir);
    throw error;
  }
  return path.resolve(dir);
}

/** A published build, and what `--only-changed` made of its capture. */
export interface PublishedTarget extends RunBuildOutput {
  readonly onlyChanged: OnlyChangedReport | null;
}

/** The directory in `--out` for the target; undefined for a temporary one. */
function outputDir({ kind }: RunTarget, { options: { out }, several }: RunShared) {
  return out === undefined || !several ? out : path.join(out, kind);
}

/** Capture the target, unless its capture is given, and publish it as a build. */
export async function publishTarget(
  prepared: PreparedTarget,
  shared: RunShared,
): Promise<PublishedTarget> {
  const { deps } = shared;
  const { target } = prepared;
  const platformOut = outputDir(target, shared);
  const chooser = chooserFor(target, { ...shared, log: deps.log });
  const dir = await captureDir(prepared, platformOut, shared, chooser.choose);
  deps.log(`loading capture from ${dir}`);
  const loaded = await loadCapture(dir);
  checkCapturePlatform(target, dir, loaded.platform);
  const device = prepared.device ?? loaded.deviceName;
  if (device === null) throw new TargusError('bad_request', noDeviceName);
  // Nobody else knows of a directory that this run made.
  const isOwn = target.kind !== 'dir' && platformOut === undefined;
  const publishing = runBuild({
    report: loaded.report,
    git: shared.git,
    ci: shared.ci,
    ciUrl: shared.ci.url,
    runtime: loaded.runtime,
    cliVersion,
    autoAccept: shared.autoAccept,
    device,
    appearance: loaded.appearance,
    ...(target.buildTarget === undefined ? {} : { target: target.buildTarget }),
    platform: loaded.platform,
    pixelRatio: loaded.pixelRatio,
    api: shared.api,
    clock: deps.clock,
    ids: deps.ids,
    compareImages: compareWithCore,
    hash: sha256Hex,
    leftOutAgainst: loaded.baselineBuildId,
    modules: loaded.modules,
    warn: deps.log,
    log: deps.log,
    isBlank: loaded.platform === 'web' ? isBlankPng : isBlankScreen,
  });
  const output = await publishing.catch(async (error: unknown) => {
    const isEmpty = isEmptyCapture(loaded.report);
    if (isOwn && isEmpty) await discard(dir);
    if (target.kind !== 'dir' && !isEmpty) deps.log(howToPublish(dir, target));
    throw error;
  });
  if (isOwn) await discard(dir);
  for (const line of formatRunSummary(output)) deps.log(line);
  return { ...output, onlyChanged: chooser.report() };
}
