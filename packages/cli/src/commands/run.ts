import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { isBlankPng, isBlankScreen, TargusError, type Clock, type IdGenerator } from '@targus/core';

import { TargusApiClient } from '../adapters/api-client.adapter.ts';
import { cryptoIdGenerator } from '../adapters/crypto-id-generator.adapter.ts';
import { execFileBuffer, type Exec } from '../adapters/exec.adapter.ts';
import { GitCli, type GitMetadata } from '../adapters/git.adapter.ts';
import { SimctlDriver } from '../adapters/simctl.adapter.ts';
import { systemClock } from '../adapters/system-clock.adapter.ts';
import { checkAppBundle } from '../capture/app-bundle.ts';
import { checkStorybook } from '../capture/storybook-dir.ts';
import { compareWithCore } from '../capture/compare-images.ts';
import { InterruptedError } from '../capture/interrupt.ts';
import { sha256Hex } from '../capture/png.ts';
import { requireToken, type CliConfig } from '../config.ts';
import { chooserFor } from '../only-changed/choose-for-target.ts';
import {
  onlyChangedSetting,
  type ChooseStories,
  type OnlyChanged,
  type OnlyChangedReport,
} from '../only-changed/choose-stories.ts';
import { exitCodeOf } from '../errors/describe-error.ts';
import { publishAfterRun, storybookOfRun } from '../publish/run-storybook.ts';
import { checkProject } from '../run/check-project.ts';
import { acceptsChanges, type AutoAccept } from '../run/auto-accept.ts';
import { commitUnderTest, type BranchContext } from '../run/ci-context.ts';
import { readCiContext, readGitInfo, requireCheckedOut } from '../run/git-info.ts';
import { loadCapture } from '../run/load-capture.ts';
import { runBuild, type RunBuildOutput, type RunGitInfo } from '../run/run-build.ts';
import {
  noDeviceName,
  prepareTarget,
  type PrepareDeps,
  type PreparedTarget,
} from '../run/prepare-target.ts';
import { runExit, type ExitFlags } from '../run/run-exit.ts';
import { jsonReport, junitReport, writeReport, type RunEnd } from '../run/run-report.ts';
import { formatRunSummary } from '../run/run-summary.ts';
import type { TargusApi } from '../run/targus-api.ts';
import { loadProjectConfig, type ProjectConfig } from '../project-config.ts';
import {
  checkCapturePlatform,
  iosCaptureSettings,
  resolveTargets,
  webCaptureSettings,
  type IosTarget,
  type WebTarget,
  type TargetFlags,
} from '../run/run-targets.ts';
import { cliVersion } from '../version.ts';
import { runCapture, type CaptureCommandOptions } from './capture.ts';
import { runWebCapture, type WebCaptureOptions } from './capture-web.ts';

/** The capture tuning flags; the device and Storybook come from the targets (ADR 0038). */
type CaptureFlags = Omit<CaptureCommandOptions, 'udid' | 'app' | 'out' | 'appearance' | 'choose'>;

export interface RunCommandOptions extends CaptureFlags, TargetFlags, ExitFlags {
  /** Where the capture is written; a fresh temp directory by default, per platform. */
  readonly out?: string;
  /** `--config`: the project config file (default: `targus.config.ts` or `.json` if present). */
  readonly config?: string;
  readonly apiUrl: string;
  /** `--base-branch`, in place of the project's default branch. */
  readonly baseBranch?: string;
  readonly branch?: string;
  readonly pr?: number;
  /** Commit the build is for, instead of `git rev-parse HEAD` (already validated as a GitSha). */
  readonly sha?: string;
  readonly autoAcceptChanges?: AutoAccept;
  readonly onlyChanged?: OnlyChanged;
  /** `--json` and `--junit-report`: files to write what came of the run to. */
  readonly json?: string;
  readonly junitReport?: string;
  /** `--publish-storybook`: a built Storybook to publish for the commit once the builds are. */
  readonly publishStorybook?: string;
}

export interface RunCommandDeps extends PrepareDeps {
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly log: (line: string) => void;
  readonly capture: (options: CaptureCommandOptions) => Promise<unknown>;
  readonly captureWeb: (options: WebCaptureOptions) => Promise<unknown>;
  readonly makeTempDir: () => Promise<string>;
  /** `log` receives a warning line for each retried request. */
  readonly createApi: (baseUrl: string, token: string, log: (line: string) => void) => TargusApi;
  readonly createGit: (exec: Exec) => GitMetadata;
  readonly loadProjectConfig: (file: string | undefined) => Promise<ProjectConfig | null>;
}

export const defaultRunDeps: RunCommandDeps = {
  exec: execFileBuffer,
  clock: systemClock,
  ids: cryptoIdGenerator,
  log: (line) => {
    process.stdout.write(`${line}\n`);
  },
  capture: (options) => runCapture(options),
  captureWeb: (options) => runWebCapture(options),
  makeTempDir: () => mkdtemp(path.join(tmpdir(), 'targus-run-')),
  createApi: (baseUrl, token, log) => new TargusApiClient({ baseUrl, token, onRetry: log }),
  createGit: (exec) => new GitCli({ exec }),
  simulatorName: (udid, exec) => new SimctlDriver({ udid, exec }).deviceName(),
  checkApp: (app, bundleId, exec) => checkAppBundle(app, { exec, bundleId }),
  checkStorybook,
  loadProjectConfig: (file) =>
    loadProjectConfig({ cwd: process.cwd(), ...(file === undefined ? {} : { file }) }),
};

function captureFlags(options: RunCommandOptions) {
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
    if (out === undefined) await rm(dir, { recursive: true, force: true });
    throw error;
  }
  return path.resolve(dir);
}

interface RunShared {
  readonly options: RunCommandOptions;
  readonly deps: RunCommandDeps;
  readonly api: TargusApi;
  readonly git: RunGitInfo;
  readonly ci: BranchContext;
  /** The build accepts its own changes. */
  readonly autoAccept: boolean;
  readonly onlyChanged: OnlyChanged;
  /** More than one platform: each capture goes to its own subdirectory of `--out`. */
  readonly several: boolean;
}

/** A published build, and what `--only-changed` made of its capture. */
export interface PublishedTarget extends RunBuildOutput {
  readonly onlyChanged: OnlyChangedReport | null;
}

async function publishTarget(
  prepared: PreparedTarget,
  shared: RunShared,
): Promise<PublishedTarget> {
  const { options, deps, target } = { ...shared, target: prepared.target };
  const platformOut =
    options.out === undefined || !shared.several
      ? options.out
      : path.join(options.out, target.kind);
  const chooser = chooserFor(target, { ...shared, log: deps.log });
  const dir = await captureDir(prepared, platformOut, shared, chooser.choose);
  deps.log(`loading capture from ${dir}`);
  const loaded = await loadCapture(dir);
  checkCapturePlatform(target, dir, loaded.platform);
  const device = prepared.device ?? loaded.deviceName;
  if (device === null) throw new TargusError('bad_request', noDeviceName);
  const output = await runBuild({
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
    isBlank: loaded.platform === 'web' ? isBlankPng : isBlankScreen,
  });
  for (const line of formatRunSummary(output)) deps.log(line);
  return { ...output, onlyChanged: chooser.report() };
}

/** Publish each target in turn; a failed platform does not stop the next (ADR 0038). */
async function publishAll(
  prepared: readonly PreparedTarget[],
  shared: RunShared,
): Promise<{ readonly builds: PublishedTarget[]; readonly error: Error | null }> {
  const { several, deps } = shared;
  const builds: PublishedTarget[] = [];
  let firstError: Error | null = null;
  for (const target of prepared) {
    const platform = target.target.kind === 'dir' ? 'capture' : target.target.kind;
    if (several) deps.log(`== ${platform} ==`);
    try {
      builds.push(await publishTarget(target, shared));
    } catch (caught) {
      const error = caught instanceof Error ? caught : new Error(String(caught));
      // Ctrl-C ends the run, not one platform of it.
      if (error instanceof InterruptedError) return { builds, error };
      if (several) deps.log(`${platform} failed: ${error.message}`);
      firstError ??= error;
    }
  }
  return { builds, error: firstError };
}

/** Write the reports the flags ask for, from the builds as the server stored them. */
async function writeReports(
  { json, junitReport: junit }: RunCommandOptions,
  api: TargusApi,
  outputs: readonly PublishedTarget[],
  end: RunEnd,
): Promise<void> {
  if (outputs.length === 0 || (json === undefined && junit === undefined)) return;
  const published = await Promise.all(
    outputs.map(async (output) => ({ output, ...(await api.listSnapshots(output.build.id)) })),
  );
  if (json !== undefined) await writeReport(json, jsonReport(published, end));
  if (junit !== undefined) await writeReport(junit, junitReport(published));
}

/** The commit, the branch and the history the builds are for. */
async function readCheckout(
  options: RunCommandOptions,
  config: CliConfig,
  defaultBranch: string,
  deps: RunCommandDeps,
): Promise<Pick<RunShared, 'git' | 'ci' | 'autoAccept'>> {
  const git = deps.createGit(deps.exec);
  const baseBranch = options.baseBranch ?? defaultBranch;
  const { branch, pr } = options;
  const ci = await readCiContext(config.ci, { branch, pr, baseBranch }, git);
  const sha = commitUnderTest(config.ci, ci, options.sha);
  const info = await readGitInfo(git, baseBranch, sha, deps.log);
  if (sha !== undefined && options.sha === undefined) await requireCheckedOut(git, sha);
  return { git: info, ci, autoAccept: acceptsChanges(options.autoAcceptChanges, ci, baseBranch) };
}

/** What a run published, and the exit code it ends with (ADR 0058). */
export interface RunResult {
  readonly builds: readonly RunBuildOutput[];
  readonly exitCode: number;
}

/**
 * `targus run`: for each platform the flags and the targus config select (ADR 0038), capture
 * (or load `--from-capture`), open a build, diff against the baselines locally, upload images and
 * submit the results (plan.md section 4). Everything that can fail cheaply (targets, devices,
 * app, token and project, git, branch) is checked before the minutes-long captures.
 */
export async function runRun(
  options: RunCommandOptions,
  config: CliConfig,
  deps: RunCommandDeps = defaultRunDeps,
): Promise<RunResult> {
  const token = requireToken(config);
  const projectConfig = await deps.loadProjectConfig(options.config);
  const onlyChanged = onlyChangedSetting(options, projectConfig);
  const targets = resolveTargets(options, projectConfig);
  const storybook = await storybookOfRun(options.publishStorybook, projectConfig, deps.log);
  const prepared: PreparedTarget[] = [];
  for (const target of targets) prepared.push(await prepareTarget(target, deps));
  const api = deps.createApi(options.apiUrl, token, deps.log);
  const project = await checkProject(api, options.apiUrl, deps.log);
  const checkout = await readCheckout(options, config, project.defaultBranch, deps);
  const several = prepared.length > 1;
  const { builds, error } = await publishAll(prepared, {
    options,
    deps,
    api,
    ...checkout,
    onlyChanged,
    several,
  });
  const exit = runExit(builds, options);
  const exitCode = error === null ? exit.code : exitCodeOf(error);
  // The builds are published by now, so a report that cannot be written does not fail the run, nor
  // hide why a platform failed.
  await writeReports(options, api, builds, { exitCode, error: error?.message ?? null }).catch(
    (caught: unknown) => {
      const why = caught instanceof Error ? caught.message : String(caught);
      deps.log(`warning: could not write the reports: ${why}`);
    },
  );
  if (storybook !== null) {
    const { git, ci } = checkout;
    const commit = { sha: git.sha, branch: ci.branch, prNumber: ci.prNumber };
    await publishAfterRun({
      dir: storybook,
      ...commit,
      api,
      apiUrl: options.apiUrl,
      log: deps.log,
    });
  }
  if (error !== null) throw error;
  if (exit.reason !== null) deps.log(`exit code ${exit.code}: ${exit.reason}`);
  return { builds, exitCode };
}
