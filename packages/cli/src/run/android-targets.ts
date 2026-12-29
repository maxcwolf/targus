import type { Appearance, ContentSize } from '@targus/core';

import type { AndroidConfig } from '../android-config.ts';
import { names, optional, refuse, type TargetFlags } from './target-flags.ts';

/** A capture on an Android emulator that runs already (ADR 0072). */
export interface AndroidTarget {
  readonly kind: 'android';
  /** The AVD name or the `adb` serial; the only emulator when it is left out. */
  readonly device?: string;
  readonly app: string;
  readonly appearance: Appearance;
  readonly appearances?: readonly Appearance[];
  readonly contentSizes?: readonly ContentSize[];
  /** The application id. */
  readonly bundleId?: string;
  readonly deviceName?: string;
  readonly buildTarget?: string;
}

/**
 * The emulator the flags and `platforms.android` name, flags over the file. `instead` is another way
 * to say what to capture, for the error of a run that names no app.
 */
export function androidTarget(
  flags: TargetFlags,
  settings: AndroidConfig,
  instead: string,
): AndroidTarget {
  const app = flags.app ?? settings.app;
  if (app === undefined) {
    return refuse(
      `pass --app <file.apk> for android, or set platforms.android.app in the targus config${instead}`,
    );
  }
  return {
    kind: 'android',
    app,
    appearance: flags.appearance ?? settings.appearance ?? 'light',
    ...optional('device', flags.device ?? settings.device),
    ...optional('appearances', settings.appearances),
    ...optional('contentSizes', settings.contentSizes),
    ...optional('bundleId', flags.bundleId ?? settings.bundleId),
    ...names(flags, settings),
  };
}
