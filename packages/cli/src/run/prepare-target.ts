import path from 'node:path';

import { isTargusError, TargusError, type Platform } from '@targus/core';

import type { Exec } from '../adapters/exec.adapter.ts';
import type { ChosenSimulator, DeviceType, Simulators } from '../adapters/simulators.adapter.ts';
import { readCaptureManifest } from '../capture/manifest.ts';
import { capturedTarget, expandCaptures } from './capture-dirs.ts';
import type { AndroidTarget } from './android-targets.ts';
import { checkDeviceFamily, findDeviceType, launchWarning, planDevice } from './device-plan.ts';
import type { IosTarget } from './ios-targets.ts';
import type { CheckedAndroid } from './prepare-android.ts';
import {
  withConfiguredNames,
  type DirTarget,
  type RunTarget,
  type WebTarget,
} from './run-targets.ts';

/** What the built app says of where it runs. */
export interface AppPlatforms {
  /** Its `UIDeviceFamily`: 1 for iPhone, 2 for iPad; null when it does not say. */
  readonly families: readonly number[] | null;
  /** The first iOS version that does not launch it; null when all do. */
  readonly refusedFrom: number | null;
}

/** What `prepareTargets` asks the machine. */
export interface PrepareDeps {
  readonly exec: Exec;
  /** The simulator `--udid` names, which may be `booted`; null when there is none. */
  readonly findSimulator: (
    udid: string,
    exec: Exec,
  ) => Promise<{ readonly udid: string; readonly name: string } | null>;
  readonly readSimulators: (exec: Exec) => Promise<Simulators>;
  /** Checks `--app` before the simulator boots and answers its bundle id (`checkAppBundle`). */
  readonly checkApp: (app: string, bundleId: string | undefined, exec: Exec) => Promise<string>;
  readonly readAppPlatforms: (app: string, exec: Exec) => Promise<AppPlatforms>;
  /** Finds the emulator and checks the APK (`checkAndroid`). */
  readonly checkAndroid: (
    target: Pick<AndroidTarget, 'app' | 'bundleId' | 'device'>,
    exec: Exec,
  ) => Promise<CheckedAndroid>;
  /** Checks that a `--storybook` directory holds a Storybook (`checkStorybook`). */
  readonly checkStorybook: (storybook: string) => Promise<void>;
}

/** What a build is kept apart by from the project's others of the same commit. */
interface Scope {
  readonly platform: Platform;
  readonly target: string;
}

/** An iOS target with what was checked before any capture. */
export interface PreparedDevice {
  readonly target: IosTarget;
  readonly scope: Scope;
  /** What the build calls the device: never the name of a simulator of targus's own. */
  readonly device: string;
  readonly bundleId: string;
  /** The simulator of the user's, or what targus finds one of its own for. */
  readonly simulator: UsersSimulator | UnplannedSimulator;
}

interface UsersSimulator {
  readonly udid: string;
  /** Why a capture on it will fail. */
  readonly warning?: string;
}

/** An Android target with what was checked before any capture. */
export interface PreparedAndroid extends Omit<CheckedAndroid, 'name'> {
  readonly target: AndroidTarget;
  readonly scope: Scope;
  readonly device: string;
}

/** A simulator of targus's own whose iOS version is still to be chosen. */
interface UnplannedSimulator {
  readonly all: Simulators;
  readonly type: DeviceType;
  /** `runtime` of the config. */
  readonly configured: string | undefined;
  readonly refusedFrom: number | null;
}

/** Any other target; `device` is null when the capture itself names it, as a browser's does. */
export interface PreparedOther {
  readonly target: WebTarget | DirTarget;
  readonly scope: Scope;
  readonly device: string | null;
}

export type PreparedTarget = PreparedDevice | PreparedAndroid | PreparedOther;

export const isDevice = (prepared: PreparedTarget): prepared is PreparedDevice =>
  prepared.target.kind === 'ios';

export const isAndroid = (prepared: PreparedTarget): prepared is PreparedAndroid =>
  prepared.target.kind === 'android';

export const noDeviceName = 'cannot tell the device name: pass --device-name';

async function simulatorOfUser(udid: string, { findSimulator, exec }: PrepareDeps) {
  const found = await findSimulator(udid, exec);
  if (found !== null) return found;
  throw new TargusError(
    'bad_request',
    `no simulator with UDID ${udid}: \`xcrun simctl list devices available\` shows the UDID of ` +
      'each one',
  );
}

/**
 * A capture directory, published as the run that captured it would: under the target it was made for,
 * else under the config's names for its platform. Its platform must be the one `--platform` asked for.
 */
async function prepareDir(dir: DirTarget): Promise<PreparedOther> {
  const { summary } = await readCaptureManifest(path.resolve(dir.dir));
  const { platform, device } = summary;
  const target = withConfiguredNames(dir, platform);
  if (target.platform !== undefined && target.platform !== platform) {
    const held = `${path.resolve(target.dir)} holds a ${platform} capture`;
    const message = `${held}, not ${target.platform}: check --platform`;
    throw new TargusError('bad_request', message);
  }
  // One an older CLI captured on a simulator does not name it.
  const name = target.deviceName ?? device.name;
  if (name === null) throw new TargusError('bad_request', noDeviceName);
  const named = dir.buildTarget ?? summary.target ?? target.buildTarget;
  const scope = { platform, target: named ?? capturedTarget(summary) };
  return { target, scope, device: name };
}

/** Whether iOS stops the app at launch on a simulator of the user's. */
async function usersSimulator(
  udid: string,
  app: string,
  deps: PrepareDeps,
  simulators: () => Promise<Simulators>,
): Promise<UsersSimulator> {
  const { refusedFrom } = await deps.readAppPlatforms(app, deps.exec);
  if (refusedFrom === null) return { udid };
  const { devices, runtimes } = await simulators();
  for (const { identifier, name: runtime } of runtimes) {
    const simulator = devices[identifier]?.find((one) => one.udid === udid);
    const warning = launchWarning(simulator?.name ?? '', runtime, refusedFrom);
    if (simulator !== undefined && warning !== null) return { udid, warning };
  }
  return { udid };
}

/** A dark capture that nobody named is kept apart from the light one. */
const deviceScope = ({ kind, appearance, buildTarget }: IosTarget | AndroidTarget): Scope => ({
  platform: kind,
  target: buildTarget ?? (appearance === 'dark' ? 'dark' : ''),
});

/**
 * An Android target. Not everyone of a team has an emulator, so what is wrong with it comes with the
 * `others`, the platforms of the run that go without.
 */
async function prepareAndroid(
  target: AndroidTarget,
  { checkAndroid, exec }: PrepareDeps,
  others: readonly string[],
): Promise<PreparedAndroid> {
  const { name, ...checked } = await checkAndroid(target, exec).catch((error: unknown) => {
    if (!isTargusError(error) || others.length === 0) throw error;
    const instead = `To run without Android, pass --platform ${others.join(',')}`;
    throw new TargusError(error.code, `${error.message}\n  ${instead}`, { cause: error });
  });
  return { target, scope: deviceScope(target), device: target.deviceName ?? name, ...checked };
}

/** An iOS target; `simulators` answers what this Mac has. */
async function prepareDevice(
  target: IosTarget,
  deps: PrepareDeps,
  simulators: () => Promise<Simulators>,
): Promise<PreparedDevice> {
  const { simulator, app } = target;
  const scope = deviceScope(target);
  if ('udid' in simulator) {
    // Also when a flag names the device: a simulator that is not there is best heard of now.
    const { udid, name } = await simulatorOfUser(simulator.udid, deps);
    const bundleId = await deps.checkApp(app, target.bundleId, deps.exec);
    const checked = await usersSimulator(udid, app, deps, simulators);
    return { target, scope, device: target.deviceName ?? name, bundleId, simulator: checked };
  }
  const all = await simulators();
  const type = findDeviceType(all, simulator.device);
  const bundleId = await deps.checkApp(app, target.bundleId, deps.exec);
  const { families, refusedFrom } = await deps.readAppPlatforms(app, deps.exec);
  checkDeviceFamily(path.basename(app), families, type);
  const wanted = { all, type, configured: simulator.runtime, refusedFrom };
  // Whatever the baseline was captured on, a runtime that is not installed is wrong already.
  planDevice(all, type, { ...wanted, baseline: null });
  return { target, scope, device: target.deviceName ?? type.name, bundleId, simulator: wanted };
}

async function prepareWeb(target: WebTarget, deps: PrepareDeps): Promise<PreparedOther> {
  await deps.checkStorybook(target.storybook);
  const scope = { platform: 'web', target: target.buildTarget ?? '' } as const;
  return { target, scope, device: target.deviceName ?? null };
}

/** Everything about the targets that can be checked in a second, before anything slow. */
export async function prepareTargets(
  targets: readonly RunTarget[],
  deps: PrepareDeps,
): Promise<PreparedTarget[]> {
  let listed: Promise<Simulators> | undefined;
  const simulators = (): Promise<Simulators> => (listed ??= deps.readSimulators(deps.exec));
  const prepared: PreparedTarget[] = [];
  const kinds = [...new Set(targets.map(({ kind }) => kind))];
  const others = kinds.filter((kind) => kind !== 'android');
  for (const target of targets) {
    if (target.kind === 'ios') prepared.push(await prepareDevice(target, deps, simulators));
    if (target.kind === 'android') prepared.push(await prepareAndroid(target, deps, others));
    if (target.kind === 'web') prepared.push(await prepareWeb(target, deps));
    if (target.kind !== 'dir') continue;
    for (const dir of await expandCaptures(target)) prepared.push(await prepareDir(dir));
  }
  return prepared;
}

/** The simulator a device is captured on, and what to say about the choice. */
export interface SimulatorChoice {
  readonly simulator: { readonly udid: string } | ChosenSimulator;
  readonly warning: string | null;
}

/**
 * Choose the iOS version of a simulator of targus's own. `baseline` answers the system of the build
 * the capture will be compared with; it is asked only when the config does not name a runtime.
 */
export async function chooseSimulator(
  { simulator }: PreparedDevice,
  baseline: () => Promise<string | null>,
): Promise<SimulatorChoice> {
  if ('udid' in simulator) {
    const { udid, warning = null } = simulator;
    return { simulator: { udid }, warning };
  }
  const { all, type, configured, refusedFrom } = simulator;
  const wishes = {
    ...{ configured, refusedFrom },
    baseline: configured === undefined ? await baseline() : null,
  };
  const { runtime, warning } = planDevice(all, type, wishes);
  return { simulator: { type, runtime }, warning };
}
