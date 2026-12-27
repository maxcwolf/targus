import { TargusError } from '@targus/core';

import { Adb } from './adb.ts';
import { findAdb, listAvds } from './android-sdk.adapter.ts';
import type { Exec } from './exec.adapter.ts';

/** A line of `adb devices`. */
export interface AdbDevice {
  readonly serial: string;
  /** `device` when it can be used; `offline`, `unauthorized` or another word when not. */
  readonly state: string;
}

/** `<serial> <state> product:… model:…`; a daemon that starts says so in lines of its own. */
export function parseAdbDevices(output: string): AdbDevice[] {
  const lines = output.split(/\r?\n/);
  const header = lines.findIndex((line) => line.startsWith('List of devices'));
  return lines.slice(header + 1).flatMap((line) => {
    const [, serial, state] = /^(\S+)\s+(no permissions|[a-z]+)/.exec(line) ?? [];
    return serial === undefined || state === undefined ? [] : [{ serial, state }];
  });
}

const isEmulator = ({ serial }: AdbDevice): boolean => serial.startsWith('emulator-');
const isReady = ({ state }: AdbDevice): boolean => state === 'device';

/** What an emulator answers to `emu avd name`: the name, then `OK`. Null for anything else. */
export function parseAvdName(output: string): string | null {
  const [name, ok] = output.trim().split(/\r?\n/);
  return ok?.trim() === 'OK' && name !== undefined && name !== '' ? name.trim() : null;
}

/** The AVD an emulator runs; null for a phone, and for one that does not say. */
export async function avdName(adb: Adb): Promise<string | null> {
  if (!adb.serial.startsWith('emulator-')) return null;
  return adb.text(['emu', 'avd', 'name']).then(parseAvdName, () => null);
}

/** `Pixel 7` for the AVD `Pixel_7`. */
export const spokenAvd = (name: string): string => name.replaceAll('_', ' ');

/** Whether two names are of one AVD: `pixel 7` is `Pixel_7`. A serial is only itself. */
export const isSameAvd = (one: string, other: string): boolean =>
  spokenAvd(one).toLowerCase() === spokenAvd(other).toLowerCase();

function refuse(message: string): never {
  throw new TargusError('bad_request', message);
}

const cures: Readonly<Record<string, string>> = {
  offline: 'restart the emulator',
  unauthorized: 'accept the debugging prompt on its screen',
};

function notReady({ serial, state }: AdbDevice): never {
  return refuse(`${serial} is ${state}: ${cures[state] ?? 'see what `adb devices` says of it'}`);
}

/** The devices `adb` knows, and what the emulators among them are called. */
class RunningDevices {
  constructor(
    private readonly devices: readonly AdbDevice[],
    private readonly exec: Exec,
  ) {}

  /** The device `--device` names, by its serial or its AVD. */
  async named(wanted: string): Promise<string> {
    const bySerial = this.devices.find(({ serial }) => serial === wanted);
    if (bySerial !== undefined) return isReady(bySerial) ? bySerial.serial : notReady(bySerial);
    const names = await this.names(this.devices.filter(isReady).filter(isEmulator));
    const same = (name: string) => isSameAvd(name, wanted);
    const found = names.find(({ name }) => same(name));
    if (found !== undefined) return found.serial;
    const running = names.map(({ name }) => name).join(', ') || 'none';
    const avds = await listAvds(this.exec);
    const avd = avds.find(same);
    return refuse(
      `no emulator called "${wanted}" is running (running: ${running}): ` +
        (avd === undefined
          ? `start it from Android Studio${knownAvds(avds)}`
          : `start it with "emulator -avd ${avd}"`),
    );
  }

  /** The one emulator that runs. A phone is never picked by itself: a capture changes its settings. */
  async only(): Promise<string> {
    const emulators = this.devices.filter(isEmulator);
    const ready = emulators.filter(isReady);
    const [first] = ready;
    if (first !== undefined && ready.length === 1) return first.serial;
    if (ready.length > 1) {
      const names = (await this.names(ready)).map(({ name }) => name).join(', ');
      return refuse(`${ready.length} emulators are running (${names}): pass --device <name>`);
    }
    const [other] = emulators;
    if (other !== undefined) return notReady(other);
    const phones =
      this.devices.length === 0 ? '' : '. A phone is captured only if --device names it';
    return refuse(
      'no Android emulator is running: start one from Android Studio, or with ' +
        `"emulator -avd <name>"${knownAvds(await listAvds(this.exec))}${phones}`,
    );
  }

  private async names(devices: readonly AdbDevice[]) {
    const named: { serial: string; name: string }[] = [];
    for (const { serial } of devices) {
      named.push({ serial, name: (await avdName(new Adb(serial, this.exec))) ?? serial });
    }
    return named;
  }
}

const knownAvds = (avds: readonly string[]): string =>
  avds.length === 0 ? '' : ` (you have ${avds.join(', ')})`;

/** The serial of the device to capture on: the one `wanted` names, else the only emulator. */
export async function chooseAndroidDevice(wanted: string | undefined, exec: Exec): Promise<string> {
  const listed = await exec(await findAdb(exec), ['devices', '-l']);
  const running = new RunningDevices(parseAdbDevices(listed.stdout.toString('utf8')), exec);
  return wanted === undefined ? running.only() : running.named(wanted);
}
