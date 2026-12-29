import type { Appearance, ContentSize } from '@targus/core';

import type { DeviceConfig, IosConfig } from '../ios-config.ts';
import { names, optional, refuse, type TargetFlags } from './target-flags.ts';

/** What a device is captured on, before targus has looked at the simulators of this Mac. */
export type WantedSimulator =
  /** One the user looks after. */
  | { readonly udid: string }
  /** targus's own, of a simulator type and, when it is set, an iOS version such as `iOS 26.0`. */
  | { readonly device: string; readonly runtime?: string };

/**
 * An iOS capture on one device. As in the other targets, `buildTarget` is the `target` that keeps
 * the build's baselines and check apart from the platform's other captures (ADR 0056).
 */
export interface IosTarget {
  readonly kind: 'ios';
  readonly simulator: WantedSimulator;
  readonly app: string;
  readonly appearance: Appearance;
  /** What every story is also captured in; only the project config can say (ADR 0062). */
  readonly appearances?: readonly Appearance[];
  readonly contentSizes?: readonly ContentSize[];
  readonly bundleId?: string;
  readonly deviceName?: string;
  readonly buildTarget?: string;
}

/** What a device capture takes from its target, the device and the bundle id apart. */
export function nativeCaptureSettings(
  target: Pick<IosTarget, 'app' | 'appearance' | 'appearances' | 'contentSizes' | 'buildTarget'>,
) {
  const { app, appearance, appearances, contentSizes, buildTarget } = target;
  return {
    app,
    appearance,
    ...optional('appearances', appearances),
    ...optional('contentSizes', contentSizes),
    ...optional('target', buildTarget),
  };
}

/** The device of the config that `--device` names, by its target or its simulator type. */
export function namedDevice(
  device: string,
  devices: readonly DeviceConfig[],
): DeviceConfig | undefined {
  const wanted = device.toLowerCase();
  return (
    devices.find(({ target }) => target === wanted) ??
    devices.find(({ name }) => name.toLowerCase() === wanted)
  );
}

/** `the config has no device "x": use "iPhone 16" or "ipad"`. */
function unknownDevice(device: string, devices: readonly DeviceConfig[]): string {
  const known = devices.map(({ name, target }) => `"${target ?? name}"`);
  return `the config has no device "${device}": use ${known.join(' or ')}`;
}

/** Refuse the flags that say something of one device while the config names several. */
function checkSeveral(flags: TargetFlags, appearance: Appearance = 'light'): void {
  if (flags.appearance !== undefined && flags.appearance !== appearance) {
    refuse(
      '--appearance would mix light and dark images in one target: set ' +
        'platforms.ios.appearances in the targus config to capture both',
    );
  }
  const flag = flags.target === undefined ? '--device-name' : '--target';
  if ((flags.target ?? flags.deviceName) !== undefined) {
    refuse(`${flag} is for one device, and the targus config names several`);
  }
}

/** A device to capture: the simulator, and the target the config gives it. */
interface WantedDevice {
  readonly simulator: WantedSimulator;
  readonly target?: string | undefined;
}

/** `--udid`, which stands for the one device of the config or the one `--device` names. */
function ownedByUser(
  udid: string,
  { device }: TargetFlags,
  { devices = [], target }: IosConfig,
): WantedDevice {
  const simulator = { udid };
  if (devices.length < 2) {
    if (device !== undefined) refuse('--udid names the simulator already: leave --device out');
    return { simulator, target: devices[0]?.target ?? target };
  }
  if (device === undefined) {
    return refuse('--udid is one simulator, and the config has several devices: pass --device too');
  }
  const named = namedDevice(device, devices) ?? refuse(unknownDevice(device, devices));
  return { simulator, target: named.target };
}

/**
 * A `--device` that the config does not list. In place of its only one it keeps that one's target.
 * Beside several it would be compared with the images of another device, unless `--target` says
 * where it belongs.
 */
function otherDevice(
  name: string,
  { target }: TargetFlags,
  settings: IosConfig,
): { readonly name: string; readonly target?: string | undefined } {
  const { devices = [] } = settings;
  if (devices.length > 1 && target === undefined) {
    refuse(`${unknownDevice(name, devices)}, or add --target to capture another one`);
  }
  return { name, target: devices[0]?.target ?? settings.target };
}

/** The devices to capture; none when neither a flag nor the config names one. */
function wantedDevices(flags: TargetFlags, settings: IosConfig): WantedDevice[] {
  const { devices = [], runtime } = settings;
  const own = ({ name, target }: DeviceConfig): WantedDevice => ({
    simulator: { device: name, ...optional('runtime', runtime) },
    target,
  });
  if (flags.udid !== undefined) return [ownedByUser(flags.udid, flags, settings)];
  if (flags.device !== undefined) {
    return [own(namedDevice(flags.device, devices) ?? otherDevice(flags.device, flags, settings))];
  }
  return settings.udid === undefined
    ? devices.map(own)
    : [{ simulator: { udid: settings.udid }, target: settings.target }];
}

/** Whether what is captured is one of the several devices of the config, or all of them. */
function isOfSeveral({ device }: TargetFlags, devices: readonly DeviceConfig[] = []): boolean {
  return devices.length > 1 && (device === undefined || namedDevice(device, devices) !== undefined);
}

/**
 * The devices the flags and `platforms.ios` name, in the order of the list, flags over the file.
 * `instead` is another way to say what to capture, for the error of a run that names nothing.
 */
export function iosTargets(
  flags: TargetFlags,
  settings: IosConfig,
  instead: string,
): readonly [IosTarget, ...IosTarget[]] {
  if (isOfSeveral(flags, settings.devices)) checkSeveral(flags, settings.appearance);
  const app = flags.app ?? settings.app;
  const [first, ...others] = wantedDevices(flags, settings);
  if (first === undefined || app === undefined) {
    const missing = [first === undefined && '--device', app === undefined && '--app'];
    return refuse(`pass ${missing.filter(Boolean).join(' and ')}${instead}`);
  }
  if ('udid' in first.simulator && (flags.simulators ?? 1) > 1) {
    refuse('--udid is one simulator: leave --simulators out');
  }
  const toTarget = ({ simulator, target }: WantedDevice): IosTarget => ({
    kind: 'ios',
    simulator,
    app,
    appearance: flags.appearance ?? settings.appearance ?? 'light',
    ...optional('appearances', settings.appearances),
    ...optional('contentSizes', settings.contentSizes),
    ...optional('bundleId', flags.bundleId ?? settings.bundleId),
    ...names(flags, { deviceName: settings.deviceName, target }),
  });
  return [toTarget(first), ...others.map(toTarget)];
}
