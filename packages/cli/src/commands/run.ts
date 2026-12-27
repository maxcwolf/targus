import { mkdtemp } from 'node:fs/promises';
import { availableParallelism, tmpdir, totalmem } from 'node:os';
import path from 'node:path';

import { TargusApiClient } from '../adapters/api-client.adapter.ts';
import { cryptoIdGenerator } from '../adapters/crypto-id-generator.adapter.ts';
import type { Exec } from '../adapters/exec.adapter.ts';
import { GitCli, type GitMetadata } from '../adapters/git.adapter.ts';
import { systemClock } from '../adapters/system-clock.adapter.ts';
import { requireToken, type CliConfig } from '../config.ts';
import { exitCodeOf } from '../errors/describe-error.ts';
import { onlyChangedSetting, type OnlyChanged } from '../only-changed/choose-stories.ts';
import { loadProjectConfig, type ProjectConfig } from '../project-config.ts';
import { publishAfterRun, storybookOfRun } from '../publish/run-storybook.ts';
import { acceptsChanges, type AutoAccept } from '../run/auto-accept.ts';
import { checkProject } from '../run/check-project.ts';
import { checkoutWarning } from '../run/checkout-warning.ts';
import { chooseSimulators } from '../run/choose-simulators.ts';
import { commitUnderTest, unprovenBranchNote } from '../run/ci-context.ts';
import type { Machine } from '../run/device-plan.ts';
import { readCiContext, readGitInfo, requireCheckedOut } from '../run/git-info.ts';
import { defaultPrepareDeps } from '../run/prepare-deps.ts';
import {
  isDevice,
  prepareTargets,
  type PrepareDeps,
  type PreparedTarget,
} from '../run/prepare-target.ts';
import type { PublishContext } from '../run/publish-capture.ts';
import { runExit, type ExitFlags } from '../run/run-exit.ts';
import { RunReports, type ReportFlags } from '../run/run-reports.ts';
import { resolveTargets, type TargetFlags } from '../run/run-targets.ts';
import { staleBuilds } from '../run/stale-builds.ts';
import { formatTargetsSummary } from '../run/targets-summary.ts';
import type { TargusApi } from '../run/targus-api.ts';
import { captureDevices } from './capture-devices.ts';
import { runWebCapture } from './capture-web.ts';
import type { PublishedTarget } from './run-target.ts';
import { runTargets, type CaptureFlags, type RunTargetsDeps } from './target-runs.ts';

export interface RunCommandOptions extends CaptureFlags, TargetFlags, ExitFlags, ReportFlags {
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
  /** `--publish-storybook`: a built Storybook to publish for the commit once the builds are. */
  readonly publishStorybook?: string;
}

export interface RunCommandDeps extends PrepareDeps, RunTargetsDeps {
  /** `log` receives a warning line for each retried request. */
  readonly createApi: (baseUrl: string, token: string, log: (line: string) => void) => TargusApi;
  readonly createGit: (exec: Exec) => GitMetadata;
  readonly loadProjectConfig: (file: string | undefined) => Promise<ProjectConfig | null>;
  /** How big this Mac is, for how many simulators it can run at once. */
  readonly machine: Machine;
}

export const defaultRunDeps: RunCommandDeps = {
  ...defaultPrepareDeps,
  clock: systemClock,
  ids: cryptoIdGenerator,
  log: (line) => {
    process.stdout.write(`${line}\n`);
  },
  captureDevices: (requests) => captureDevices(requests),
  captureWeb: (options) => runWebCapture(options),
  makeTempDir: () => mkdtemp(path.join(tmpdir(), 'targus-run-')),
  createApi: (baseUrl, token, log) => new TargusApiClient({ baseUrl, token, onRetry: log }),
  createGit: (exec) => new GitCli({ exec }),
  loadProjectConfig: (file) =>
    loadProjectConfig({ cwd: process.cwd(), ...(file === undefined ? {} : { file }) }),
  machine: { cores: availableParallelism(), memoryGb: totalmem() / 2 ** 30 },
};

/** The commit, the branch and the history the builds are for. */
async function readCheckout(
  options: RunCommandOptions,
  config: CliConfig,
  defaultBranch: string,
  deps: RunCommandDeps,
): Promise<Pick<PublishContext, 'git' | 'ci' | 'autoAccept'>> {
  const git = deps.createGit(deps.exec);
  const baseBranch = options.baseBranch ?? defaultBranch;
  const { branch, pr } = options;
  const ci = await readCiContext(config.ci, { branch, pr, baseBranch }, git);
  const note = unprovenBranchNote(ci, baseBranch);
  if (note !== null) deps.log(note);
  const sha = commitUnderTest(config.ci, ci, options.sha);
  const info = await readGitInfo(git, baseBranch, sha, deps.log);
  if (sha !== undefined && options.sha === undefined) await requireCheckedOut(git, sha);
  return { git: info, ci, autoAccept: acceptsChanges(options.autoAcceptChanges, ci, baseBranch) };
}

/** What a run published, and the exit code it ends with (ADR 0058). */
export interface RunResult {
  readonly builds: readonly PublishedTarget[];
  readonly exitCode: number;
}

/** Publish the Storybook of `--publish-storybook`, also when a target failed: it is not to blame. */
async function publishStorybook(
  dir: string | null,
  { api, git, ci }: PublishContext,
  { options, log }: { readonly options: RunCommandOptions; readonly log: (line: string) => void },
): Promise<void> {
  if (dir === null) return;
  const commit = { sha: git.sha, branch: ci.branch, prNumber: ci.prNumber };
  await publishAfterRun({ dir, ...commit, api, apiUrl: options.apiUrl, log });
}

/**
 * What on somebody's own computer makes a build show something else than its commit, or keeps its check
 * from GitHub. Not in CI, which builds what it checks out, and where a checkout gives every file the time of the job.
 */
async function localWarnings(
  prepared: readonly PreparedTarget[],
  { ci, git }: PublishContext,
  { exec }: RunCommandDeps,
): Promise<string[]> {
  if (ci.url !== null) return [];
  const dir = process.cwd();
  return [
    ...(await staleBuilds(prepared, dir, exec)),
    ...(await checkoutWarning(git.sha, dir, exec)),
  ];
}

/** The builds, and the first error, which is the one the run ends with. */
function resultOf(runs: Awaited<ReturnType<typeof runTargets>>) {
  return {
    builds: runs.flatMap(({ output }) => output ?? []),
    error: runs.flatMap((run) => run.error ?? [])[0] ?? null,
  };
}

/** Everything a run does but report how it failed. */
async function captureAndPublish(
  options: RunCommandOptions,
  config: CliConfig,
  deps: RunCommandDeps,
  reports: RunReports,
): Promise<RunResult> {
  const { log, machine } = deps;
  const token = requireToken(config);
  const projectConfig = await deps.loadProjectConfig(options.config);
  const onlyChanged = onlyChangedSetting(options, projectConfig);
  const targets = resolveTargets(options, projectConfig);
  const storybook = await storybookOfRun(options.publishStorybook, projectConfig, log);
  const prepared = await prepareTargets(targets, deps);
  const api = deps.createApi(options.apiUrl, token, log);
  const project = await checkProject(api, options.apiUrl, log);
  const context = { api, ...(await readCheckout(options, config, project.defaultBranch, deps)) };
  const warnings = await localWarnings(prepared, context, deps);
  for (const line of warnings) log(line);
  const { simulators = 1 } = options;
  const devices = prepared.filter(isDevice);
  const choices = await chooseSimulators(devices, context, { simulators, machine, log });
  // Whoever stops the run wants it to end here, not to upload a Storybook first.
  const runs = await runTargets({ prepared, choices, flags: options, onlyChanged, context, deps });
  const { builds, error } = resultOf(runs);
  const exit = runExit(builds, options);
  const exitCode = error === null ? exit.code : exitCodeOf(error);
  if (builds.length > 0) {
    await reports.write(api, builds, { exitCode, error: error?.message ?? null });
  }
  await publishStorybook(storybook, context, { options, log });
  // The warnings again: a line for each story has pushed them off the screen by now.
  for (const line of [...formatTargetsSummary(runs), ...warnings]) log(line);
  if (error !== null) throw error;
  if (exit.reason !== null) log(`exit code ${exit.code}: ${exit.reason}`);
  return { builds, exitCode };
}

/**
 * `targus run`: for each device and platform the flags and the targus config select (ADR 0038,
 * ADR 0069), capture (or load `--from-capture`), open a build, diff against the baselines locally,
 * upload images and submit the results (plan.md section 4). Everything that can fail cheaply
 * (targets, devices, app, token and project, git, branch) is checked before the minutes-long
 * captures.
 */
export async function runRun(
  options: RunCommandOptions,
  config: CliConfig,
  deps: RunCommandDeps = defaultRunDeps,
): Promise<RunResult> {
  const reports = new RunReports(options, deps.log);
  await reports.clear();
  try {
    return await captureAndPublish(options, config, deps, reports);
  } catch (caught) {
    const error = caught instanceof Error ? caught : new Error(String(caught));
    await reports.writeFailure({ exitCode: exitCodeOf(error), error: error.message });
    throw caught;
  }
}
