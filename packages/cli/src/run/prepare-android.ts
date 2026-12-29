import { Adb } from '../adapters/adb.ts';
import { chooseAndroidDevice } from '../adapters/adb-device-list.ts';
import { androidDeviceName, sdkLevel } from '../adapters/android-device.adapter.ts';
import type { Exec } from '../adapters/exec.adapter.ts';
import { androidGuide, checkApk, howToBuildApk } from '../capture/apk.ts';
import { androidEnv } from '../config.ts';
import type { AndroidTarget } from './android-targets.ts';

const betaNote = `Android support is beta: see ${androidGuide}#what-is-not-verified`;

/** The emulator and the app of an Android target, once both were looked at. */
export interface CheckedAndroid {
  readonly serial: string;
  readonly name: string;
  readonly bundleId: string;
  readonly isDebugBuild: boolean;
  /** What the run says before the capture. */
  readonly notes: readonly string[];
}

/** Find the emulator and check the APK, before anything on the device is changed. */
export async function checkAndroid(
  { app, bundleId, device }: Pick<AndroidTarget, 'app' | 'bundleId' | 'device'>,
  exec: Exec,
): Promise<CheckedAndroid> {
  const serial = await chooseAndroidDevice(device ?? androidEnv().serial, exec);
  const adb = new Adb(serial, exec);
  const checked = await checkApk(app, { exec, bundleId, sdk: await sdkLevel(adb) });
  const debugNote =
    'warning: this is a debug build, which loads its JavaScript from Metro: if it does not ' +
    `connect, ${await howToBuildApk(process.cwd())}`;
  return {
    serial,
    name: await androidDeviceName(adb),
    ...checked,
    notes: [betaNote, ...(checked.isDebugBuild ? [debugNote] : [])],
  };
}
