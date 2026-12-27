import { setTimeout as delay } from 'node:timers/promises';

import { gestureHandleRegions, TargusError } from '@targus/core';

import type { Adb } from './adb.ts';
import { avdName, spokenAvd } from './adb-device-list.ts';
import type { DeviceFacts } from './simulators.adapter.ts';

const seconds = 1000;
const minutes = 60 * seconds;

const bootTimeoutMs = 5 * minutes;
const bootPollMs = 2 * seconds;

/** The first Android with a language for each app (`cmd locale`). */
const oldestSdk = 33;

/** What `navigation_mode` is when the bottom of the screen has a gesture handle, and no buttons. */
const gestures = '2';

type Sleep = (ms: number) => Promise<void>;

const property = (adb: Adb, name: string): Promise<string> => adb.shell(`getprop ${name}`);

/** The API level, such as 36; null when the device does not say. */
export async function sdkLevel(adb: Adb): Promise<number | null> {
  const level = Number.parseInt(await property(adb, 'ro.build.version.sdk').catch(() => ''), 10);
  return Number.isNaN(level) ? null : level;
}

/** Wait until Android has started, and refuse a version that is too old. */
export async function waitUntilBooted(adb: Adb, sleep: Sleep = (ms) => delay(ms)): Promise<void> {
  await adb.text(['wait-for-device'], bootTimeoutMs);
  for (let waited = 0; ; waited += bootPollMs) {
    const booted = await property(adb, 'sys.boot_completed').catch(() => '');
    if (booted === '1') break;
    if (waited >= bootTimeoutMs) {
      throw new TargusError('internal', `the emulator ${adb.serial} did not finish starting`);
    }
    await sleep(bootPollMs);
  }
  const sdk = await sdkLevel(adb);
  if (sdk !== null && sdk < oldestSdk) {
    throw new TargusError(
      'bad_request',
      `targus needs Android 13 (API ${oldestSdk}) or later, and ${adb.serial} has API ${sdk}`,
    );
  }
}

/** `Pixel 7` for an emulator, by its AVD; the model of any other device. */
export async function androidDeviceName(adb: Adb): Promise<string> {
  const avd = await avdName(adb);
  if (avd !== null) return spokenAvd(avd);
  return (await property(adb, 'ro.product.model').catch(() => '')) || adb.serial;
}

/** The dots per inch that `wm density` answers, by preference what somebody set in its place. */
export function parseDensity(output: string): number | null {
  const [, density] =
    /Override density: (\d+)/.exec(output) ?? /Physical density: (\d+)/.exec(output) ?? [];
  return density === undefined ? null : Number(density);
}

/** What a capture has to know of the Android device it runs on, once that has started. */
export async function describeAndroid(adb: Adb): Promise<DeviceFacts> {
  await waitUntilBooted(adb);
  const release = await property(adb, 'ro.build.version.release').catch(() => '');
  const density = parseDensity(await adb.shell('wm density').catch(() => ''));
  const navigation = await adb.shell('settings get secure navigation_mode').catch(() => '');
  return {
    name: await androidDeviceName(adb),
    runtime: release === '' ? null : `Android ${release} (API ${await sdkLevel(adb)})`,
    deviceType: null,
    pixelRatio: density === null ? null : density / 160,
    isIpad: false,
    systemRegions: (screen) =>
      density === null || navigation !== gestures ? [] : gestureHandleRegions(screen, density),
  };
}
