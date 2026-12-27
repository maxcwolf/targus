import { Appearance, BuildTarget, ContentSize } from '@targus/core';
import { z } from 'zod';

/** `platforms.android` of the targus config. Beta: docs/guide/android.md says what is unverified. */
export const AndroidConfig = z.strictObject({
  /** The release APK to install. */
  app: z.string().min(1).optional(),
  /** The AVD name of a running emulator, or its `adb` serial (default: the only one that runs). */
  device: z.string().min(1).optional(),
  deviceName: z.string().min(1).optional(),
  appearance: Appearance.optional(),
  /** What every story is also captured in, unless it sets its own list. */
  appearances: z.array(Appearance).optional(),
  contentSizes: z.array(ContentSize).optional(),
  /** The application id, when it cannot be read from the APK. */
  bundleId: z.string().min(1).optional(),
  target: BuildTarget.min(1).optional(),
});
export type AndroidConfig = z.infer<typeof AndroidConfig>;
