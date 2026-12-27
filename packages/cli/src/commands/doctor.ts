import path from 'node:path';

import { launchChromium } from '../adapters/chromium.adapter.ts';
import { TargusApiClient } from '../adapters/api-client.adapter.ts';
import { execFileBuffer, type Exec } from '../adapters/exec.adapter.ts';
import { GitCli } from '../adapters/git.adapter.ts';
import { defaultPort } from '../adapters/simulators.adapter.ts';
import { androidBuildScript } from '../capture/apk.ts';
import type { CliConfig } from '../config.ts';
import { checkAndroidApp, checkAndroidBeta, checkAndroidSwitch } from '../doctor/android-checks.ts';
import {
  checkBuiltApp,
  checkDecorator,
  checkMetroList,
  checkPackages,
  type AppCheckInput,
} from '../doctor/app-checks.ts';
import {
  formatFinding,
  ok,
  problem,
  reasonOf,
  runCheck,
  type Check,
  type Finding,
} from '../doctor/check.ts';
import { checkPort, checkSimulators, checkXcode } from '../doctor/ios-checks.ts';
import {
  appPort,
  checkAndroidAddress,
  checkCaptureMode,
  checkChannelAddress,
  checkOpening,
} from '../doctor/launch-checks.ts';
import {
  checkDefaultBranch,
  checkHistory,
  checkRepository,
  checkServer,
  checkWorkflowBranch,
  type Project,
} from '../doctor/server-checks.ts';
import { checkChromium, checkWebList, checkWebStorybook } from '../doctor/web-checks.ts';
import {
  selectPlatforms,
  type CapturePlatformName,
  type ProjectConfig,
} from '../project-config.ts';
import { defaultPrepareDeps } from '../run/prepare-deps.ts';
import type { PrepareDeps } from '../run/prepare-target.ts';
import type { TargusApi } from '../run/targus-api.ts';
import { installedVersion, readText } from '../setup/app-files.ts';
import { detectApp, askGit, type DetectedApp } from '../setup/detect-app.ts';
import { workflowPath } from '../setup/github-workflow.ts';

export interface DoctorCommandOptions {
  readonly platforms?: readonly CapturePlatformName[];
  readonly loadProjectConfig: () => Promise<ProjectConfig | null>;
  readonly loadConfig: () => CliConfig;
}

export interface DoctorCommandDeps {
  readonly cwd: string;
  readonly exec: Exec;
  readonly platform: NodeJS.Platform;
  readonly port: number;
  readonly readAppPlatforms: PrepareDeps['readAppPlatforms'];
  readonly checkAndroid: PrepareDeps['checkAndroid'];
  readonly log: (line: string) => void;
  readonly createApi: (baseUrl: string, token: string) => TargusApi;
  readonly launchBrowser: typeof launchChromium;
}

const defaultDoctorDeps = (): DoctorCommandDeps => ({
  cwd: process.cwd(),
  exec: execFileBuffer,
  platform: process.platform,
  port: defaultPort,
  readAppPlatforms: defaultPrepareDeps.readAppPlatforms,
  checkAndroid: defaultPrepareDeps.checkAndroid,
  log: (line) => {
    process.stdout.write(`${line}\n`);
  },
  // Someone waits for the answer, and can ask again.
  createApi: (baseUrl, token) =>
    new TargusApiClient({
      baseUrl,
      token,
      timeoutMs: 10_000,
      retry: { attempts: 1, initialDelayMs: 0 },
    }),
  launchBrowser: launchChromium,
});

interface LoadedConfig {
  readonly config: ProjectConfig | null;
  readonly finding: Finding;
}

async function loadConfigFinding(
  load: () => Promise<ProjectConfig | null>,
  { targus, root, packageManager }: DetectedApp,
): Promise<LoadedConfig> {
  try {
    const config = await load();
    return config === null
      ? { config, finding: problem('there is no targus config', `${targus} init`) }
      : { config, finding: ok('the targus config can be read') };
  } catch (error) {
    const what = reasonOf(error).replaceAll(`${root}${path.sep}`, '');
    // A config in TypeScript imports the CLI, which is a dependency like any other.
    const isNotInstalled = what.includes('Cannot find package');
    const fix = isNotInstalled ? `${packageManager.name} install` : 'correct that file';
    return { config: null, finding: problem(what, fix) };
  }
}

/** What to check: `--platform`, else the config, else the Storybooks the app has. */
function platformsOf(
  { platforms }: DoctorCommandOptions,
  config: ProjectConfig | null,
  { onDevice, web }: DetectedApp,
): readonly CapturePlatformName[] {
  if (platforms !== undefined || config?.platforms !== undefined) {
    return selectPlatforms(platforms, config);
  }
  return [
    ...(onDevice === null ? [] : ['ios' as const]),
    ...(web === null ? [] : ['web' as const]),
  ];
}

async function iosChecks(input: AppCheckInput, deps: DoctorCommandDeps): Promise<Check[]> {
  const { exec, platform, port } = deps;
  const { app, config } = input;
  const onMac = platform === 'darwin';
  return [
    checkPackages(input),
    checkDecorator(input),
    checkOpening(input),
    checkCaptureMode(input),
    checkChannelAddress(input),
    checkMetroList(input),
    checkXcode(exec, platform),
    ...(onMac ? [...checkSimulators(deps, config), checkBuiltApp(input)] : []),
    ...(onMac ? [checkPort(exec, (await appPort(app)) ?? port)] : []),
  ];
}

async function androidChecks(input: AppCheckInput, deps: DoctorCommandDeps): Promise<Check[]> {
  const { checkAndroid, exec, port } = deps;
  return [
    checkPackages(input),
    checkDecorator(input),
    checkOpening(input, [androidBuildScript]),
    checkAndroidSwitch(input),
    checkAndroidAddress(input),
    checkAndroidApp(input, checkAndroid),
    checkPort(exec, (await appPort(input.app)) ?? port),
    checkAndroidBeta,
  ];
}

function webChecks(input: AppCheckInput, { launchBrowser, exec }: DoctorCommandDeps): Check[] {
  const { app, config } = input;
  const { name, add } = app.packageManager;
  const { root, web } = app;
  const storybook =
    config === null
      ? path.join(root, web?.outputDir ?? 'storybook-static')
      : config.platforms?.web?.storybook;
  const buildCommand = web?.buildCommand ?? 'npx storybook build';
  return [
    checkWebStorybook({ root, storybook, buildCommand, exec }),
    checkWebList(input),
    checkChromium(launchBrowser, [name, ...add].join(' ')),
  ];
}

/**
 * The app, with a targus command that works before the CLI is installed in it. `npx targus` would
 * then run whatever npm has under that name, and `yarn targus` nothing. npx comes with Node, so this
 * is right for every package manager.
 */
async function detectAppForDoctor({ cwd, exec }: DoctorCommandDeps): Promise<DetectedApp> {
  const app = await detectApp(cwd, exec);
  const hasScript = app.packageJson.scripts.targus !== undefined;
  const hasCli = hasScript || (await installedVersion(app.root, '@targus/cli')) !== null;
  return hasCli ? app : { ...app, targus: 'npx @targus/cli' };
}

/** The project's default branch, asked of origin when the checkout does not know it. */
const isOnOrigin =
  (exec: Exec, cwd: string) =>
  async (branch: string): Promise<boolean> => {
    const args = ['ls-remote', '--heads', 'origin', branch];
    return ((await askGit(exec, cwd, args)) ?? '') !== '';
  };

/** One at a time: some of them start a program. */
async function runAll(checks: readonly Check[]): Promise<(Finding | null)[]> {
  const findings: (Finding | null)[] = [];
  for (const check of checks) findings.push(await runCheck(check));
  return findings;
}

/** The token, the server, and whether this checkout belongs to the project the token is for. */
async function publishingChecks(
  { repoRoot }: DetectedApp,
  { loadConfig }: DoctorCommandOptions,
  { cwd, exec, createApi }: DoctorCommandDeps,
): Promise<(Finding | null)[]> {
  const git = new GitCli({ exec, cwd });
  const projects: Project[] = [];
  const onProject = (project: Project): void => {
    projects.push(project);
  };
  const history = await runCheck(checkHistory(git));
  const server = await runCheck(checkServer({ loadConfig, createApi, onProject }));
  const [project] = projects;
  if (project === undefined) return [history, server];
  const workflow = await readText(path.join(repoRoot, workflowPath));
  const remote = await askGit(exec, cwd, ['remote', 'get-url', 'origin']);
  return [
    history,
    server,
    await runCheck(checkRepository(project, remote)),
    await runCheck(checkDefaultBranch(project, git, isOnOrigin(exec, cwd))),
    await runCheck(
      checkWorkflowBranch(
        project,
        workflow === null ? null : { path: workflowPath, text: workflow },
      ),
    ),
  ];
}

type Count = Readonly<Record<Finding['level'], number>>;

/** The last line: what stands between the app and a build. */
function verdict({ problem: problems, warning: warnings }: Count, targus: string): string {
  if (problems > 0) {
    const what = problems === 1 ? '1 problem' : `${problems} problems, listed in the order to fix`;
    return `${what}. After a fix, run \`${targus} doctor\` again.`;
  }
  if (warnings === 0) return `Ready: \`${targus} run\` captures and publishes a build.`;
  const what = warnings === 1 ? 'the warning' : `the ${warnings} warnings`;
  return `No problem was found, but look at ${what} above before \`${targus} run\`.`;
}

/** Prints the findings of one part under its title. */
type Report = (title: string, findings: readonly (Finding | null)[]) => void;

/**
 * `targus doctor`: everything a first build needs, checked in the order to fix it in, with one fix
 * for each problem. It changes nothing. Answers the exit code: 1 when there is a problem.
 */
export async function runDoctor(
  options: DoctorCommandOptions,
  deps: DoctorCommandDeps = defaultDoctorDeps(),
): Promise<number> {
  const { log } = deps;
  const count = { ok: 0, warning: 0, problem: 0 };
  const report: Report = (title, findings) => {
    log(title);
    for (const finding of findings) {
      if (finding === null) continue;
      count[finding.level] += 1;
      for (const line of formatFinding(finding)) log(line);
    }
  };
  const app = await detectAppForDoctor(deps);
  const { config, finding } = await loadConfigFinding(options.loadProjectConfig, app);
  const platforms = platformsOf(options, config, app);
  const input = { app, config, exec: deps.exec };
  report('Setup', [finding]);
  if (platforms.includes('ios')) report('iOS capture', await runAll(await iosChecks(input, deps)));
  if (platforms.includes('android')) {
    report('Android capture (beta)', await runAll(await androidChecks(input, deps)));
  }
  if (platforms.includes('web')) report('Web capture', await runAll(webChecks(input, deps)));
  report('Publishing', await publishingChecks(app, options, deps));
  log('');
  log(verdict(count, app.targus));
  return count.problem === 0 ? 0 : 1;
}
