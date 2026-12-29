import type { Appearance } from '../contracts/build.ts';
import type { ContentSize } from '../contracts/content-size.ts';

/** Status bar values pinned before capture so the clock and signal never cause a diff. */
export interface StatusBarOverrides {
  readonly time: string;
  readonly batteryLevel: number;
  readonly cellularBars: number;
}

/**
 * A device the CLI renders stories on (plan.md section 5.1). `packages/cli` has an adapter for each
 * kind: `SimctlDriver` for iOS simulators and `AdbDriver` for Android emulators.
 */
export interface DeviceDriver {
  /** Boot the device and wait until it accepts installs. Idempotent. */
  boot(): Promise<void>;
  /** Install the app bundle at `appPath` (a `.app` directory for iOS). */
  install(appPath: string): Promise<void>;
  /**
   * Launch the installed app with launch-time environment variables, stopping a running copy. It
   * starts in US English and UTC, whatever the device is set to (ADR 0062).
   */
  launch(bundleId: string, env: Readonly<Record<string, string>>): Promise<void>;
  /**
   * Whether the process `launch` started for `bundleId` is still alive (ADR 0021). Cheap enough
   * to poll every second. `true` when the driver cannot tell, so an unknown never fails a run.
   */
  isAppRunning(bundleId: string): Promise<boolean>;
  /**
   * Stop the operating system from drawing its own notices over the app, such as the "Ready for
   * Apple Intelligence" banner on iOS simulators (ADR 0033). Called after every `boot`, since a
   * notice can arrive at any point in a run; a device that has none of them is not an error.
   */
  silenceSystemNotices(): Promise<void>;
  /**
   * Put the device in light or dark mode, so an app whose theme follows the system renders the
   * same on every machine (ADR 0035). Called after `boot` and before the app is launched: a
   * launched app starts in the new mode, while a running one cross-fades into it.
   */
  setAppearance(appearance: Appearance): Promise<void>;
  /**
   * Set the system text size, the preferred content size category (ADR 0042). Called after
   * `boot` to pin the default, and during a capture for a story that asks for another size. A
   * running app on iOS lays its text out again at once; one on Android has to be launched again
   * after this and `setAppearance` (ADR 0072), and is stopped by them.
   */
  setContentSize(contentSize: ContentSize): Promise<void>;
  /**
   * Ask the system for as little movement as it has a setting for (ADR 0062): reduced motion, a
   * text cursor that does not blink, no introduction over the keyboard. Called after `boot` and
   * before the app is launched, which reads it at start-up.
   */
  reduceMotion(): Promise<void>;
  /** Override the status bar so captures are deterministic. */
  setStatusBar(overrides: StatusBarOverrides): Promise<void>;
  /**
   * Stop the app `launch` started, and put every setting this driver has changed back to what it
   * was. For the end of a capture, however it ends: a step that fails is reported as a warning,
   * never thrown, and nothing can be changed afterwards.
   */
  restore(): Promise<void>;
  /** Capture the full screen as PNG bytes at device resolution. */
  screenshot(): Promise<Uint8Array>;
  /** Shut the device down, for good: it is not started again. Safe to call when it is not booted. */
  shutdown(): Promise<void>;
}
