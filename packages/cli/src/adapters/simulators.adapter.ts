import path from 'node:path';

import { TargusError, type IgnoredRegion } from '@targus/core';
import { z } from 'zod';

import type { PngSize } from '../capture/png.ts';
import { ExecError, execFileBuffer, type Exec } from './exec.adapter.ts';
import type { SimulatorInfo } from './simctl-device-list.ts';

const DeviceType = z.object({
  name: z.string(),
  identifier: z.string().default(''),
  /** `iPhone` or `iPad`. */
  productFamily: z.string().default(''),
  bundlePath: z.string().default(''),
});
export type DeviceType = z.infer<typeof DeviceType>;

const Runtime = z.object({
  /** `iOS 26.0`; two runtimes can share a name, each for other devices. */
  name: z.string(),
  identifier: z.string(),
  version: z.string(),
  isAvailable: z.boolean().default(true),
  supportedDeviceTypes: z.array(z.object({ name: z.string() })).default([]),
});
export type SimulatorRuntime = z.infer<typeof Runtime>;

const Simulator = z.object({
  name: z.string(),
  udid: z.string(),
  isAvailable: z.boolean().default(true),
  state: z.string().default(''),
  deviceTypeIdentifier: z.string().default(''),
});

const SimctlList = z.object({
  devicetypes: z.array(DeviceType),
  runtimes: z.array(Runtime),
  devices: z.record(z.string(), z.array(Simulator)),
});
/** What `xcrun simctl list --json` says this Mac has. */
export type Simulators = z.infer<typeof SimctlList>;

export async function readSimulators(exec: Exec = execFileBuffer): Promise<Simulators> {
  const { stdout } = await exec('xcrun', ['simctl', 'list', '--json']);
  try {
    return SimctlList.parse(JSON.parse(stdout.toString('utf8')));
  } catch (error) {
    throw new TargusError(
      'internal',
      'could not read the output of `xcrun simctl list --json`: run it yourself to see what it ' +
        'prints, and check that `xcode-select -p` points at the Xcode you expect',
      { cause: error },
    );
  }
}

const newestFirst = (a: SimulatorRuntime, b: SimulatorRuntime): number =>
  b.version.localeCompare(a.version, undefined, { numeric: true });

/** The iOS versions installed, newest first. */
export function iosRuntimes({ runtimes }: Simulators): SimulatorRuntime[] {
  return runtimes
    .filter(({ name, isAvailable }) => isAvailable && name.startsWith('iOS '))
    .sort(newestFirst);
}

/** The iOS versions installed that have simulators of `type`, newest first. */
export function runtimesOf(all: Simulators, type: DeviceType): SimulatorRuntime[] {
  return iosRuntimes(all).filter(({ supportedDeviceTypes }) =>
    supportedDeviceTypes.some(({ name }) => name === type.name),
  );
}

/** `iPhone-17` for `com.apple.CoreSimulator.SimDeviceType.iPhone-17`; null for no identifier. */
export const typeId = (identifier: string): string | null =>
  identifier === '' ? null : (identifier.split('.').at(-1) ?? null);

/** The scale of a device type's screen, such as 3; null for the old ones that do not say. */
export async function screenScale(
  { bundlePath }: DeviceType,
  exec: Exec = execFileBuffer,
): Promise<number | null> {
  const plist = path.join(bundlePath, 'Contents/Resources/capabilities.plist');
  const key = 'capabilities.ScreenDimensionsCapability.main-screen-scale';
  const text = await exec('plutil', ['-extract', key, 'raw', '-o', '-', plist]).then(
    ({ stdout }) => stdout.toString('utf8'),
    () => '',
  );
  const scale = Number.parseFloat(text);
  return scale > 0 ? scale : null;
}

/** What a capture has to know of the simulator, or the Android emulator, it runs on. */
export interface DeviceFacts extends SimulatorInfo {
  /** Device pixels per point; null when the device does not say. */
  readonly pixelRatio: number | null;
  readonly isIpad: boolean;
  /** It is off, so a capture on it ends with it off; it counts as on when this is left out. */
  readonly isOff?: boolean;
  /** What the system draws over the app; the home indicator of iOS when left out. */
  readonly systemRegions?: (screen: PngSize) => readonly IgnoredRegion[];
}

export const isIpad = ({ productFamily }: DeviceType): boolean => productFamily === 'iPad';

/** The facts of the simulator `udid`, or null when simctl does not list it. */
export async function describeSimulator(
  udid: string,
  exec: Exec = execFileBuffer,
): Promise<DeviceFacts | null> {
  const all = await readSimulators(exec);
  for (const [identifier, simulators] of Object.entries(all.devices)) {
    const simulator = simulators.find((other) => other.udid === udid);
    if (simulator === undefined) continue;
    const type = all.devicetypes.find((one) => one.identifier === simulator.deviceTypeIdentifier);
    return {
      name: simulator.name,
      runtime: all.runtimes.find((one) => one.identifier === identifier)?.name ?? null,
      deviceType: typeId(simulator.deviceTypeIdentifier),
      pixelRatio: type === undefined ? null : await screenScale(type, exec),
      isIpad: type !== undefined && isIpad(type),
      isOff: simulator.state === 'Shutdown',
    };
  }
  return null;
}

/** A simulator type on one iOS version: a device targus finds or creates simulators of its own for. */
export interface ChosenSimulator {
  readonly type: DeviceType;
  readonly runtime: SimulatorRuntime;
}

/** A simulator of targus's own. */
export interface OwnSimulator {
  readonly udid: string;
  readonly name: string;
  /** It is on already, so a capture leaves it on. */
  readonly isBooted: boolean;
  /** It was just created, and will be busy for minutes after its first start. */
  readonly isNew: boolean;
}

/** The port a run uses when it is not told another. */
export const defaultPort = 7007;

/**
 * The name of a simulator of targus's own. A run on another port has other simulators, so that two
 * runs on one Mac never drive the same one.
 */
function ownName({ type, runtime }: ChosenSimulator, port: number, count: number): string {
  const suffixes = [port === defaultPort ? '' : ` port ${port}`, count === 1 ? '' : ` #${count}`];
  return `targus ${type.name} (${runtime.name})${suffixes.join('')}`;
}

export interface OwnSimulatorRequest {
  readonly chosen: ChosenSimulator;
  readonly port: number;
  /** 1 for the device's first simulator, 2 for the next. */
  readonly count: number;
}

async function createSimulator(
  name: string,
  { type, runtime }: ChosenSimulator,
  exec: Exec,
): Promise<string> {
  const args = ['simctl', 'create', name, type.name, runtime.identifier];
  try {
    return (await exec('xcrun', args)).stdout.toString('utf8').trim();
  } catch (error) {
    if (!(error instanceof ExecError)) throw error;
    throw new TargusError(
      'internal',
      `could not create simulator "${name}": ${error.stderr.trim() || error.message}\n` +
        '  each simulator needs 1 to 2 GB of disk',
      { cause: error },
    );
  }
}

/**
 * targus's own simulator for a type and an iOS version, created when there is none. Never one of
 * the user's: that one may be running, or be set up in a way of its own.
 */
export async function ownSimulator(
  { chosen, port, count }: OwnSimulatorRequest,
  exec: Exec,
  log: (line: string) => void,
): Promise<OwnSimulator> {
  const name = ownName(chosen, port, count);
  const existing = (await readSimulators(exec)).devices[chosen.runtime.identifier]?.find(
    (simulator) => simulator.name === name && simulator.isAvailable,
  );
  if (existing !== undefined) {
    const { udid, state } = existing;
    return { udid, name, isBooted: state !== 'Shutdown', isNew: false };
  }
  log(`creating simulator "${name}" (first time only, takes a minute or two)`);
  return { udid: await createSimulator(name, chosen, exec), name, isBooted: false, isNew: true };
}
