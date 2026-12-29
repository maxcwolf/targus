import { homeIndicatorRegions, type IgnoredRegion } from '@targus/core';

import type { Exec } from '../adapters/exec.adapter.ts';
import { checkApk } from '../capture/apk.ts';
import { checkAppBundle } from '../capture/app-bundle.ts';
import type { PngSize } from '../capture/png.ts';
import { findAppModules } from '../only-changed/find-app-modules.ts';

interface CheckAppOptions {
  readonly exec: Exec;
  /** The app's id, when it is known: the app then only has to be there. */
  readonly bundleId?: string | undefined;
}

/** What a capture does differently on iOS and on Android, besides its driver (ADR 0072). */
export interface NativePlatform {
  readonly name: 'ios' | 'android';
  /** What the log calls a device. */
  readonly device: 'simulator' | 'emulator';
  /**
   * `live`: a running app follows a change of the appearance or the text size. `relaunch`: the
   * system ends its screen then, so each setting is captured in a session of its own.
   */
  readonly settingChanges: 'live' | 'relaunch';
  /** Checks the app and answers its id. */
  readonly checkApp: (app: string, options: CheckAppOptions) => Promise<string>;
  /** What the app was bundled from, for `--only-changed`. */
  readonly findModules: typeof findAppModules;
  /** What the system draws over the app on a device that has not said so itself. */
  readonly systemRegions: (screen: PngSize) => readonly IgnoredRegion[];
}

export const iosPlatform: NativePlatform = {
  name: 'ios',
  device: 'simulator',
  settingChanges: 'live',
  checkApp: checkAppBundle,
  findModules: findAppModules,
  systemRegions: homeIndicatorRegions,
};

export const androidPlatform: NativePlatform = {
  name: 'android',
  device: 'emulator',
  settingChanges: 'relaunch',
  checkApp: async (app, options) => (await checkApk(app, { ...options, sdk: null })).bundleId,
  findModules: () =>
    Promise.resolve({ missing: 'targus cannot tell yet what an Android app was bundled from' }),
  systemRegions: () => [],
};
