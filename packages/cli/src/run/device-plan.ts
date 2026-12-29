import { TargusError } from '@targus/core';

import {
  isIpad,
  iosRuntimes,
  runtimesOf,
  type ChosenSimulator,
  type DeviceType,
  type SimulatorRuntime,
  type Simulators,
} from '../adapters/simulators.adapter.ts';

// Which simulator each device of a run is captured on, decided before anything slow (ADR 0069).

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** `"A"`, `"A" or "B"`, `"A", "B" or "C"`. */
function anyOf(names: readonly string[]): string {
  const quoted = names.map((name) => `"${name}"`);
  const last = quoted.pop() ?? '';
  return quoted.length === 0 ? last : `${quoted.join(', ')} or ${last}`;
}

/** How many simulator types an error names at most. */
const maxCandidates = 5;

/**
 * The simulator type called `name`, whatever its case. Never a guess: which "iPad mini" is the
 * newest changes with Xcode, and with it every image.
 */
export function findDeviceType(all: Simulators, name: string): DeviceType {
  const type = all.devicetypes.find((one) => sameName(one.name, name));
  if (type !== undefined) return type;
  const usable = all.devicetypes.filter((one) => runtimesOf(all, one).length > 0);
  const similar = usable.filter((one) => one.name.toLowerCase().includes(name.toLowerCase()));
  const phones = usable.filter((one) => one.name.startsWith('iPhone'));
  const candidates = (similar.length > 0 ? similar : phones).slice(0, maxCandidates);
  const hint =
    candidates.length === 0
      ? 'this Mac has no iOS simulator runtime: install one with `xcodebuild -downloadPlatform iOS`'
      : `use ${anyOf(candidates.map((one) => one.name))}`;
  throw new TargusError('bad_request', `no simulator type is called "${name}": ${hint}`);
}

/** `UIDeviceFamily` of an app that runs on it. */
const familyOf = (type: DeviceType): number => (isIpad(type) ? 2 : 1);

/**
 * Refuse a device that `app` was not built for: an iPad shows an iPhone app in a small window over
 * the wallpaper. `families` is the app's `UIDeviceFamily`, null when it does not say.
 */
export function checkDeviceFamily(
  app: string,
  families: readonly number[] | null,
  type: DeviceType,
): void {
  if (families === null || families.includes(familyOf(type))) return;
  const message = isIpad(type)
    ? `${app} does not support iPad (UIDeviceFamily): ${type.name} would show it in a small ` +
      "window. Set ios.supportsTablet in app.json (Expo) or the target's devices in Xcode and " +
      'rebuild, or remove the device'
    : `${app} supports only iPad (UIDeviceFamily): build it for iPhone too, or remove ${type.name}`;
  throw new TargusError('bad_request', message);
}

/** What decides the iOS version of a device, the first first. */
export interface RuntimeWishes {
  /** `runtime` of the config. */
  readonly configured?: string | undefined;
  /** The system of the build this run will be compared with; null when there is none. */
  readonly baseline: string | null;
  /** The first iOS version that does not launch the app; null when all do. */
  readonly refusedFrom: number | null;
}

export interface PlannedDevice extends ChosenSimulator {
  /** What to say about the choice. */
  readonly warning: string | null;
}

const listed = (runtimes: readonly SimulatorRuntime[]): string =>
  [...new Set(runtimes.map(({ name }) => name))].reverse().join(', ') || 'none';

/** `wanted` is `iOS 26.0`, or `26.0` alone. The version of `iOS 18.3` is `18.3.1`: go by the name. */
function configuredRuntime(all: Simulators, type: DeviceType, wanted: string): SimulatorRuntime {
  const runtime = runtimesOf(all, type).find(
    ({ name }) => sameName(name, wanted) || sameName(name, `iOS ${wanted}`),
  );
  if (runtime !== undefined) return runtime;
  throw new TargusError(
    'bad_request',
    `${type.name} needs a runtime this Mac does not have for it: ${wanted}. ` +
      `Installed: ${listed(iosRuntimes(all))}`,
  );
}

function noRuntime(all: Simulators, type: DeviceType, refusedFrom: number | null): TargusError {
  const installed = `Installed: ${listed(iosRuntimes(all))}`;
  return new TargusError(
    'bad_request',
    refusedFrom === null || runtimesOf(all, type).length === 0
      ? `this Mac has no iOS version that ${type.name} runs on: install one with ` +
          `\`xcodebuild -downloadPlatform iOS\`. ${installed}`
      : `iOS ${refusedFrom} does not launch this app, which has no UIApplicationSceneManifest, ` +
          `and this Mac has no older iOS for ${type.name}: install one with ` +
          `\`xcodebuild -downloadPlatform iOS -buildVersion 26.2\`. ${installed}`,
  );
}

/** Say that a simulator the user chose stops the app at launch; null when it does not. */
export function launchWarning(
  simulator: string,
  runtime: string,
  refusedFrom: number | null,
): string | null {
  const version = Number.parseInt(runtime.replace(/^iOS /, ''), 10);
  if (refusedFrom === null || !(version >= refusedFrom)) return null;
  return `${simulator} (${runtime}) does not launch this app, which has no UIApplicationSceneManifest`;
}

/**
 * The iOS version to capture `type` on: the configured one, else the one of the baseline build, so
 * that an update of the CI image does not change every story, else the newest installed.
 */
export function planDevice(
  all: Simulators,
  type: DeviceType,
  { configured, baseline, refusedFrom }: RuntimeWishes,
): PlannedDevice {
  if (configured !== undefined) {
    const runtime = configuredRuntime(all, type, configured);
    return { type, runtime, warning: launchWarning(type.name, runtime.name, refusedFrom) };
  }
  const usable = runtimesOf(all, type).filter(
    ({ version }) => refusedFrom === null || Number.parseInt(version, 10) < refusedFrom,
  );
  const same = usable.find(({ name }) => name === baseline);
  if (same !== undefined) return { type, runtime: same, warning: null };
  const [newest] = usable;
  if (newest === undefined) throw noRuntime(all, type, refusedFrom);
  const warning =
    baseline === null
      ? null
      : `the baseline was captured on ${baseline}, which this Mac cannot use for ${type.name}: ` +
        `using ${newest.name}. Text and shadows may differ in every story`;
  return { type, runtime: newest, warning };
}

/** The Mac a run is on. */
export interface Machine {
  readonly cores: number;
  readonly memoryGb: number;
}

/** How many simulators a Mac runs at once without its captures becoming unstable, roughly. */
export function simulatorsThatFit({ cores, memoryGb }: Machine): number {
  return Math.max(1, Math.floor(Math.min(cores / 4, (memoryGb - 4) / 4)));
}

/** From how many cores on the first line of a run says that it could capture two devices at once. */
const coresForHint = 8;

export interface DevicesLine {
  readonly devices: readonly ChosenSimulator[];
  readonly simulators: number;
  readonly machine: Machine;
  readonly isCi: boolean;
}

/** What a run says before it captures its devices. */
export function describePlan({ devices, simulators, machine, isCi }: DevicesLine): string[] {
  const names = devices.map(({ type, runtime }) => `${type.name} (${runtime.name})`);
  const atOnce = Math.min(simulators, names.length);
  const rounds = Array.from({ length: Math.ceil(names.length / atOnce) }, (_, round) =>
    names.slice(round * atOnce, (round + 1) * atOnce).join(' and '),
  );
  const isHinted = !isCi && simulators === 1 && names.length > 1 && machine.cores >= coresForHint;
  const hint = isHinted ? ' (--simulators 2 captures two at once)' : '';
  return [
    `capturing ${rounds.join(', then ')}${hint}`,
    ...(simulators > simulatorsThatFit(machine)
      ? [
          `warning: this Mac may be too small for ${simulators} simulators at once: captures can ` +
            'become unstable',
        ]
      : []),
  ];
}
