import { Appearance, BuildTarget, GitSha } from '@targus/core';
import { InvalidArgumentError, Option, type Command } from 'commander';

import { defaultPort } from './adapters/simulators.adapter.ts';
import { parsePlatformList, ViewportText, type CapturePlatformName } from './project-config.ts';

// What more than one command takes: the parsers of flag values, and the flags they share.

export function integer(value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new InvalidArgumentError('expected a non-negative integer');
  }
  return parsed;
}

export function positiveInteger(value: string): number {
  const parsed = integer(value);
  if (parsed === 0) throw new InvalidArgumentError('expected a positive integer');
  return parsed;
}

/** A port to listen on; 0 lets the system pick one. */
function port(value: string): number {
  const parsed = integer(value);
  if (parsed > 65535) throw new InvalidArgumentError('expected a port from 0 to 65535');
  return parsed;
}

export function gitSha(value: string): string {
  const parsed = GitSha.safeParse(value);
  if (!parsed.success) throw new InvalidArgumentError('expected a full 40-character git sha');
  return parsed.data;
}

function positiveNumber(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 4) {
    throw new InvalidArgumentError('expected a number above 0, at most 4');
  }
  return parsed;
}

function viewport(value: string): { width: number; height: number } {
  const parsed = ViewportText.safeParse(value);
  if (!parsed.success) throw new InvalidArgumentError('expected WIDTHxHEIGHT, e.g. 1200x900');
  return parsed.data;
}

export function buildTarget(value: string): string {
  const parsed = BuildTarget.min(1).safeParse(value);
  if (!parsed.success) throw new InvalidArgumentError('expected a name of 1 to 64 characters');
  return parsed.data;
}

export function onlyChanged(value: string): 'always' {
  if (value !== 'always') throw new InvalidArgumentError('expected nothing, or always');
  return value;
}

function platformList(value: string): CapturePlatformName[] {
  try {
    return parsePlatformList(value);
  } catch (error) {
    throw new InvalidArgumentError(error instanceof Error ? error.message : String(error));
  }
}

/**
 * `--appearance`, a new Option for each command, since Commander keeps state on each one. Its
 * default (light) is applied after the targus config, which may set another.
 */
function appearanceOption(): Option {
  return new Option(
    '--appearance <mode>',
    'light or dark mode of the device, set before launch (default: light)',
  ).choices(Appearance.options);
}

/** Which API the commands that talk to it use. */
export function addApiFlag(command: Command): Command {
  return command.option(
    '--api-url <url>',
    'targus API base URL (default: env TARGUS_API_URL, else http://localhost:8787)',
  );
}

/** `--config`, for the commands that read the project config. */
export function addConfigFileFlag(command: Command): Command {
  return command.option(
    '--config <path>',
    'project config file (default: targus.config.ts or .json, if present)',
  );
}

/** Where and for which commit something is published, when CI and git do not say it. */
export function addCommitFlags(command: Command, what: string): Command {
  return command
    .option('--branch <name>', 'branch (default: from CI env, then git)')
    .option('--pr <n>', 'pull request number (default: from CI env)', positiveInteger)
    .option('--sha <sha>', `commit of the ${what} (default: the pull request, else HEAD)`, gitSha);
}

/** The flags that choose platforms, for the commands that capture or are about captures (ADR 0038). */
export function addConfigFlags(command: Command): Command {
  return addConfigFileFlag(
    command.option(
      '--platform <list>',
      'ios, android (beta) or web, or several as ios,web (default: the config, else ios)',
      platformList,
    ),
  );
}

/** The most simulators a run may use at once. */
const maxSimulators = 8;

function simulatorCount(value: string): number {
  const parsed = positiveInteger(value);
  if (parsed > maxSimulators) {
    throw new InvalidArgumentError(`expected a number from 1 to ${maxSimulators}`);
  }
  return parsed;
}

/** The app, and what it is captured on (ADR 0069). */
function addDeviceFlags(command: Command): Command {
  return command
    .option('--app <path>', 'the built app: a simulator .app for ios, an .apk for android')
    .option(
      '--device <name>',
      "ios: simulator type, such as 'iPhone 16', or the target or name of one of the devices in " +
        'the config; targus creates the simulator (default: every device in the config). ' +
        'android: AVD name or adb serial of a running emulator (default: the only one)',
    )
    .option('--udid <id>', 'ios: a simulator of your own, instead of --device')
    .option(
      '--simulators <n>',
      `ios: how many simulators may run at once, 1 to ${maxSimulators} (default: 1)`,
      simulatorCount,
    );
}

/** The flags that choose platforms and say where each one's app or Storybook is (ADR 0038). */
function addTargetFlags(command: Command): Command {
  return addDeviceFlags(addConfigFlags(command))
    .option('--storybook <dir|url>', 'web: built Storybook directory, or the URL of one')
    .option('--viewport <WxH>', 'web: browser viewport in CSS pixels (default: 1200x900)', viewport)
    .option('--pixel-ratio <n>', 'web: device pixels per CSS pixel (default: 1)', positiveNumber)
    .option(
      '--concurrency <n>',
      'web: stories captured at once (default: half the processors, 2 to 8)',
      positiveInteger,
    );
}

/** The capture tuning flags `capture` and `run` share. */
export function addCaptureFlags(command: Command): Command {
  return addTargetFlags(command)
    .addOption(appearanceOption())
    .option('--bundle-id <id>', 'bundle id or Android application id (default: read from the app)')
    .option('--port <n>', 'Storybook channel port the app connects to', port, defaultPort)
    .option('--host <address>', 'address the channel listens on (default: this machine only)')
    .option('--settle <ms>', 'wait after storyRendered before the first screenshot', integer, 300)
    .option('--stability-gap <ms>', 'gap between the first two stability screenshots', integer, 150)
    .option('--render-timeout <ms>', 'how long to wait for storyRendered', integer, 10000)
    .option('--connect-timeout <ms>', 'how long to wait for the app to connect', integer, 60000)
    .option('--attempts <n>', 'stability attempts, settle doubling each time', integer, 3)
    .option('--filter <text>', 'only stories whose id or title contains this text')
    .option('--limit <n>', 'capture at most this many stories', integer);
}
