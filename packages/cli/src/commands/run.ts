import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { TargusApiClient } from '../adapters/api-client.adapter.ts';
import { cryptoIdGenerator } from '../adapters/crypto-id-generator.adapter.ts';
import { execFileBuffer, type Exec } from '../adapters/exec.adapter.ts';
import { GitCli, type GitMetadata } from '../adapters/git.adapter.ts';
import { SimctlDriver } from '../adapters/simctl.adapter.ts';
import { systemClock } from '../adapters/system-clock.adapter.ts';
import { checkAppBundle } from '../capture/app-bundle.ts';
import { checkStorybook } from '../capture/storybook-dir.ts';
import { InterruptedError } from '../capture/interrupt.ts';
import { requireToken, type CliConfig } from '../config.ts';
import { onlyChangedSetting, type OnlyChanged } from '../only-changed/choose-stories.ts';
import { exitCodeOf } from '../errors/describe-error.ts';
import { publishAfterRun, storybookOfRun } from '../publish/run-storybook.ts';
import { checkProject } from '../run/check-project.ts';
import { acceptsChanges, type AutoAccept } from '../run/auto-accept.ts';
import { commitUnderTest, unprovenBranchNote } from '../run/ci-context.ts';
import { readCiContext, readGitInfo, requireCheckedOut } from '../run/git-info.ts';
import { type RunBuildOutput } from '../run/run-build.ts';
import { prepareTarget, type PrepareDeps, type PreparedTarget } from '../run/prepare-target.ts';
import { runExit, type ExitFlags } from '../run/run-exit.ts';
import { RunReports, type ReportFlags } from '../run/run-reports.ts';
import type { TargusApi } from '../run/targus-api.ts';
import { loadProjectConfig, type ProjectConfig } from '../project-config.ts';
import { resolveTargets, type TargetFlags } from '../run/run-targets.ts';
import { runCapture } from './capture.ts';
import { runWebCapture } from './capture-web.ts';
import {
  publishTarget,
  type CaptureFlags,
  type CaptureTargetDeps,
  type PublishedTarget,
  type RunShared,
} from './run-target.ts';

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

export interface RunCommandDeps extends PrepareDeps, CaptureTargetDeps {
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
  const note = unprovenBranchNote(ci, baseBranch);
  if (note !== null) deps.log(note);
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

/** Publish the Storybook of `--publish-storybook`, also when a platform failed: it is not to blame. */
async function publishStorybook(
  dir: string | null,
  { api, git, ci }: RunShared,
  { apiUrl }: RunCommandOptions,
  log: (line: string) => void,
): Promise<void> {
  if (dir === null) return;
  const commit = { sha: git.sha, branch: ci.branch, prNumber: ci.prNumber };
  await publishAfterRun({ dir, ...commit, api, apiUrl, log });
}

async function captureAndPublish(
  options: RunCommandOptions,
  config: CliConfig,
  deps: RunCommandDeps,
  reports: RunReports,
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
  const shared: RunShared = { options, deps, api, ...checkout, onlyChanged, several };
  const { builds, error } = await publishAll(prepared, shared);
  // Whoever stopped the run wants it to end, not to upload a Storybook first.
  if (error instanceof InterruptedError) throw error;
  const exit = runExit(builds, options);
  const exitCode = error === null ? exit.code : exitCodeOf(error);
  if (builds.length > 0) {
    await reports.write(api, builds, { exitCode, error: error?.message ?? null });
  }
  await publishStorybook(storybook, shared, options, deps.log);
  if (error !== null) throw error;
  if (exit.reason !== null) deps.log(`exit code ${exit.code}: ${exit.reason}`);
  return { builds, exitCode };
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
