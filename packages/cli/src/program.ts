import { defaultMaxDiffPixels, TargusError } from '@targus/core';
import { Command, Option } from 'commander';

import { runCapture, type CaptureCommandOptions } from './commands/capture.ts';
import { runWebCapture, type WebCaptureOptions } from './commands/capture-web.ts';
import { runCompare, type CompareCommandOptions } from './commands/compare.ts';
import { runPublish, type PublishCommandOptions } from './commands/publish.ts';
import { runRun, type RunCommandOptions, type RunResult } from './commands/run.ts';
import { runSkip, type SkipCommandOptions } from './commands/skip.ts';
import { debugEnabled, loadConfig, type CliConfig, type ConfigOverrides } from './config.ts';
import { describeError } from './errors/describe-error.ts';
import { writeFixtureCapture } from './fixtures/fixture-capture.ts';
import {
  addCaptureFlags,
  addCommitFlags,
  addConfigFileFlag,
  addConfigFlags,
  buildTarget,
  gitSha,
  integer,
  onlyChanged,
} from './program-flags.ts';
import {
  loadProjectConfig,
  type CapturePlatformName,
  type ProjectConfig,
} from './project-config.ts';
import {
  iosCaptureSettings,
  resolveCaptureTarget,
  webCaptureSettings,
  type TargetFlags,
} from './run/run-targets.ts';
import { cliVersion } from './version.ts';

/** What each command does once its options are parsed. Tests swap these out. */
export interface CommandRunners {
  readonly capture: (options: CaptureCommandOptions) => Promise<unknown>;
  readonly captureWeb: (options: WebCaptureOptions) => Promise<unknown>;
  readonly compare: (options: CompareCommandOptions) => Promise<unknown>;
  readonly run: (options: RunCommandOptions, config: CliConfig) => Promise<RunResult>;
  readonly skip: (options: SkipCommandOptions, config: CliConfig) => Promise<unknown>;
  readonly publish: (options: PublishCommandOptions, config: CliConfig) => Promise<unknown>;
  readonly fixtureCapture: (dir: string) => Promise<unknown>;
}

const defaultRunners: CommandRunners = {
  capture: (options) => runCapture(options),
  captureWeb: (options) => runWebCapture(options),
  compare: (options) => runCompare(options),
  run: (options, config) => runRun(options, config),
  skip: (options, config) => runSkip(options, config),
  publish: (options, config) => runPublish(options, config),
  fixtureCapture: (dir) => writeFixtureCapture(dir),
};

export interface ProgramOptions {
  /**
   * Reads and validates the environment, with the flags that override it (`--api-url`). Called
   * only when `run`, `skip` or `publish` (the commands that need it) runs, before any device work, so `--help` and
   * `--version` work with no environment at all. Default: `loadConfig()`.
   */
  readonly loadConfig?: (overrides: ConfigOverrides) => CliConfig;
  /** Ends a run that published its builds with 1 or 0 (ADR 0058). Default: `process.exitCode`. */
  readonly setExitCode?: (code: number) => void;
  /** Print stack traces with errors. Default: `TARGUS_DEBUG=1`. */
  readonly debug?: boolean;
  readonly runners?: Partial<CommandRunners>;
  /** Reads `targus.config.ts`, `.json` or `--config` (ADR 0038). Default: `loadProjectConfig`. */
  readonly loadProjectConfig?: (file: string | undefined) => Promise<ProjectConfig | null>;
}

/**
 * `run` options as Commander parses them: `--api-url` is checked by `loadConfig` at run time,
 * and `--max-diff-pixels` is parsed only to be refused.
 */
type RunFlags = Omit<RunCommandOptions, 'apiUrl' | 'platforms'> & {
  readonly apiUrl?: string;
  readonly maxDiffPixels?: string;
  /** `--platform`, parsed; renamed to `platforms` for the run. */
  readonly platform?: readonly CapturePlatformName[];
};

/** Report anything a command throws as a few plain lines on stderr and the mapped exit code. */
function reportErrors<T>(
  program: Command,
  debug: boolean,
  action: (options: T) => Promise<unknown>,
): (options: T) => Promise<void> {
  return async (options) => {
    try {
      await action(options);
    } catch (error) {
      const { message, exitCode, code } = describeError(error, { debug });
      program.error(message, { exitCode, code });
    }
  };
}

type Report = <T>(action: (options: T) => Promise<unknown>) => (options: T) => Promise<void>;

/** `capture` options as Commander parses them, before the target is resolved (ADR 0038). */
type CaptureFlagValues = Omit<CaptureCommandOptions, 'udid' | 'app' | 'appearance'> &
  Omit<TargetFlags, 'platforms' | 'fromCapture' | 'deviceName' | 'target'> & {
    readonly platform?: readonly CapturePlatformName[];
    readonly config?: string;
  };

type LoadProject = (file: string | undefined) => Promise<ProjectConfig | null>;

/** Pick the one platform `capture` runs and hand its options to that platform's runner. */
function captureAction(load: LoadProject, runners: CommandRunners) {
  return async (flags: CaptureFlagValues): Promise<unknown> => {
    const { platform, config, ...rest } = flags;
    const target = resolveCaptureTarget(
      { ...rest, ...(platform === undefined ? {} : { platforms: platform }) },
      await load(config),
    );
    const tuning = {
      out: flags.out,
      settle: flags.settle,
      stabilityGap: flags.stabilityGap,
      renderTimeout: flags.renderTimeout,
      attempts: flags.attempts,
      ...(flags.filter === undefined ? {} : { filter: flags.filter }),
      ...(flags.limit === undefined ? {} : { limit: flags.limit }),
    };
    if (target.kind === 'web') {
      return runners.captureWeb({ ...tuning, ...webCaptureSettings(target) });
    }
    return runners.capture({
      ...tuning,
      ...iosCaptureSettings(target),
      port: flags.port,
      ...(flags.host === undefined ? {} : { host: flags.host }),
      connectTimeout: flags.connectTimeout,
      ...(target.bundleId === undefined ? {} : { bundleId: target.bundleId }),
    });
  };
}

function addCaptureCommand(
  program: Command,
  report: Report,
  run: (flags: CaptureFlagValues) => Promise<unknown>,
): void {
  const command = program
    .command('capture')
    .description('Capture every story to a directory with a manifest.json (works offline).')
    .option('--udid <id>', 'ios: simulator UDID (xcrun simctl list devices)')
    .option('--app <path>', 'ios: path to the built simulator .app')
    .requiredOption('--out <dir>', 'output directory');
  addCaptureFlags(command).action(report(run));
}

type LoadEnvironment = (overrides: ConfigOverrides) => CliConfig;

function runWithConfig(
  load: LoadEnvironment,
  run: CommandRunners['run'],
  setExitCode: (code: number) => void,
) {
  return async (flags: RunFlags): Promise<void> => {
    const { maxDiffPixels, platform, ...options } = flags;
    if (maxDiffPixels !== undefined) {
      throw new TargusError(
        'bad_request',
        '`targus run` takes no --max-diff-pixels: the server owns the limit and sends it with ' +
          'the build. Use --max-diff-pixels with `targus compare`, which runs offline.',
      );
    }
    const config = load({ apiUrl: options.apiUrl });
    const platforms = platform === undefined ? {} : { platforms: platform };
    setExitCode((await run({ ...options, ...platforms, apiUrl: config.apiUrl }, config)).exitCode);
  };
}

/** `skip` options as Commander parses them. */
type SkipFlags = Omit<SkipCommandOptions, 'apiUrl' | 'platforms'> &
  Pick<RunFlags, 'apiUrl' | 'platform'>;

function skipWithConfig(load: LoadEnvironment, skip: CommandRunners['skip']) {
  return ({ platform, ...options }: SkipFlags): Promise<unknown> => {
    const config = load({ apiUrl: options.apiUrl });
    const platforms = platform === undefined ? {} : { platforms: platform };
    return skip({ ...options, ...platforms, apiUrl: config.apiUrl }, config);
  };
}

/** `publish` options as Commander parses them. */
type PublishFlags = Omit<PublishCommandOptions, 'apiUrl'> & Pick<RunFlags, 'apiUrl'>;

function publishWithConfig(load: LoadEnvironment, publish: CommandRunners['publish']) {
  return (options: PublishFlags): Promise<unknown> => {
    const config = load({ apiUrl: options.apiUrl });
    return publish({ ...options, apiUrl: config.apiUrl }, config);
  };
}

/** Which API the commands that talk to it use. */
function addApiFlag(command: Command): Command {
  return command.option(
    '--api-url <url>',
    'targus API base URL (default: env TARGUS_API_URL, else http://localhost:8787)',
  );
}

/** How a run ends, and what it leaves for the CI (ADR 0058). */
function addOutcomeFlags(command: Command): Command {
  return command
    .option(
      '--auto-accept-changes [branch]',
      'accept what changed without a review, on every branch or on one (* matches any text)',
    )
    .option('--exit-code-on-changes', 'exit 1 when a change is not approved (default: 0)')
    .option('--exit-zero', 'exit 0 once the build is published, even if a story failed')
    .option('--json <file>', 'write what came of the run as JSON')
    .option('--junit-report <file>', 'write a JUnit report with a test per story');
}

function addSkipCommand(
  program: Command,
  report: Report,
  skip: (options: SkipFlags) => Promise<unknown>,
): void {
  const command = program
    .command('skip')
    .description('Let the checks of a commit pass without a capture, when no story can change.')
    .option('--target <name>', 'the target whose check passes (default: as for `run`)', buildTarget)
    .option('--sha <sha>', 'commit of the check (default: the pull request, else HEAD)', gitSha);
  addConfigFlags(addApiFlag(command)).action(report(skip));
}

function addRunCommand(
  program: Command,
  report: Report,
  run: (options: RunFlags) => Promise<unknown>,
): void {
  const command = program
    .command('run')
    .description('Capture, diff against the baselines and publish a build (what CI calls).')
    .option('--udid <id>', 'simulator UDID (not needed with --from-capture)')
    .option('--app <path>', 'path to the built simulator .app (not needed with --from-capture)')
    .option('--out <dir>', 'where to write the capture (default: a temp directory)')
    .option('--from-capture <dir>', 'skip the simulator and use a `targus capture` directory')
    .option('--device-name <name>', 'device the build is for (default: the simulator name)')
    .option(
      '--target <name>',
      'keeps the baselines and the check of this capture apart, e.g. ipad (default: dark for a ' +
        'dark capture, else none)',
      buildTarget,
    )
    .option(
      '--base-branch <branch>',
      "branch the baselines are on (default: the project's default branch)",
    );
  addCommitFlags(command, 'build')
    .option(
      '--publish-storybook <dir>',
      'also publish this built Storybook, as `targus publish` does (default: publish.storybook ' +
        'in the config)',
    )
    .option(
      '--only-changed [when]',
      'leave out the stories a change cannot affect; `always` on the default branch too',
      onlyChanged,
    )
    .option('--no-only-changed', 'capture every story, whatever the project config says')
    // Refused with a plain message rather than "unknown option": the server owns it (ADR 0028).
    .addOption(new Option('--max-diff-pixels <n>').hideHelp());
  addOutcomeFlags(addCaptureFlags(addApiFlag(command))).action(report(run));
}

function addPublishCommand(
  program: Command,
  report: Report,
  publish: (options: PublishFlags) => Promise<unknown>,
): void {
  const command = program
    .command('publish')
    .description('Publish the built web Storybook of a commit, to open it beside the captures.')
    .option(
      '--storybook <dir>',
      'what `storybook build` wrote (default: the one in the config, else ./storybook-static)',
    );
  addConfigFileFlag(addApiFlag(addCommitFlags(command, 'Storybook'))).action(report(publish));
}

function addFixtureCommand(
  program: Command,
  report: Report,
  run: CommandRunners['fixtureCapture'],
): void {
  program
    .command('fixture-capture', { hidden: true })
    .description('Write a tiny three-story capture directory for tests and the e2e suite.')
    .argument('<dir>', 'output directory')
    .action(report(run));
}

function addCompareCommand(program: Command, report: Report, run: CommandRunners['compare']): void {
  program
    .command('compare')
    .description('Diff a capture against a baseline capture and write an HTML report.')
    .requiredOption('--current <dir>', 'capture directory to check')
    .requiredOption('--baseline <dir>', 'capture directory to compare against')
    .requiredOption('--out <dir>', 'report directory')
    .option(
      '--max-diff-pixels <n>',
      'how many pixels may differ in an unchanged story',
      integer,
      defaultMaxDiffPixels,
    )
    .action(report(run));
}

/** Build the `targus` command tree. `bin.ts` parses process.argv with it. */
export function createProgram(options: ProgramOptions = {}): Command {
  const { runners = {}, debug = debugEnabled() } = options;
  const program = new Command('targus')
    .description('Visual review for React Native on-device Storybook.')
    .version(cliVersion, '-v, --version');
  const report: Report = (action) => reportErrors(program, debug, action);
  const environment =
    options.loadConfig ?? ((overrides: ConfigOverrides) => loadConfig(undefined, overrides));
  const setExitCode =
    options.setExitCode ??
    ((code: number) => {
      process.exitCode = code;
    });
  const allRunners: CommandRunners = { ...defaultRunners, ...runners };
  const loadProject: LoadProject =
    options.loadProjectConfig ??
    ((file) => loadProjectConfig({ cwd: process.cwd(), ...(file === undefined ? {} : { file }) }));
  addCaptureCommand(program, report, captureAction(loadProject, allRunners));
  addCompareCommand(program, report, allRunners.compare);
  addRunCommand(program, report, runWithConfig(environment, allRunners.run, setExitCode));
  addSkipCommand(program, report, skipWithConfig(environment, allRunners.skip));
  addPublishCommand(program, report, publishWithConfig(environment, allRunners.publish));
  addFixtureCommand(program, report, allRunners.fixtureCapture);
  return program;
}
