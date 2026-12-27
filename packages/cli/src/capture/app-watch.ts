import { TargusError, type DeviceDriver, type StorybookChannel } from '@targus/core';

/** Where the simulator writes an app's crash report on the host. */
export const crashReportDir = '~/Library/Logs/DiagnosticReports';

/** How often `whileAppRuns` asks the driver whether the app process is alive. */
export const defaultAppPollMs = 1000;

/** How the app went away: its process ended, or it dropped the channel while still running. */
export type AppGone = 'exited' | 'disconnected';

const iosCrashHint = `look for its crash report in ${crashReportDir}`;

/** The app under test went away during a capture (ADR 0021). */
export class AppExitedError extends TargusError {
  override readonly name = 'AppExitedError';

  /** `when` completes the sentence "the app exited …"; `hint` says where to look for the reason. */
  constructor(
    readonly bundleId: string,
    readonly how: AppGone,
    when: string,
    hint: string = iosCrashHint,
  ) {
    super(
      'internal',
      how === 'disconnected'
        ? `the app ${bundleId} closed its Storybook channel connection ${when}`
        : `the app ${bundleId} exited ${when}, probably a crash: ${hint}`,
    );
  }
}

/** A driver that may know more of its device than the port asks of every one. */
export interface NativeDriver extends DeviceDriver {
  /** Why the app is gone, in the device's own words, or where to look for them. */
  explainExit?(bundleId: string): Promise<string>;
  /** What did not work on the device, and may show in the captures. */
  readonly warnings?: readonly string[];
}

/** The app under test, and how to tell that it is gone. */
export interface AppWatchInput {
  readonly driver: NativeDriver;
  readonly channel: StorybookChannel;
  readonly bundleId: string;
  readonly pollMs: number;
}

/**
 * Run `work` while watching the app, and reject with an `AppExitedError` as soon as its process
 * is gone (polled every `pollMs`) or it drops the channel, instead of letting the work wait out
 * its timeouts. `when` says in that error what the app was doing. Whichever way it ends, the watch
 * stops, and the signal `work` got is aborted, so that work still running can stop.
 */
export async function whileAppRuns<T>(
  input: AppWatchInput,
  when: string,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  // First: when it starts an app again that was gone, the channel forgets that one there and then.
  const working = work(controller.signal);
  let stopPolling = (): void => undefined;
  const dropped = input.channel.whenDisconnected();
  const gone = new Promise<never>((_resolve, reject) => {
    const { bundleId, driver } = input;
    const fail = (how: AppGone): void => {
      const reason = how === 'exited' ? driver.explainExit?.(bundleId) : undefined;
      if (reason === undefined) {
        reject(new AppExitedError(bundleId, how, when));
        return;
      }
      void reason
        .catch(() => undefined)
        .then((hint) => {
          reject(new AppExitedError(bundleId, how, when, hint));
        });
    };
    stopPolling = pollProcess(input, () => {
      fail('exited');
    });
    void dropped.then(async () => {
      const running = await input.driver.isAppRunning(input.bundleId).catch(() => true);
      fail(running ? 'disconnected' : 'exited');
    });
  });
  try {
    return await Promise.race([working, gone]);
  } finally {
    stopPolling();
    controller.abort();
    // The work hears of the lost connection first, but this error says what it means.
    if (await isSettled(dropped)) await gone;
  }
}

/** Whether `promise` was resolved before this was asked. */
const isSettled = (promise: Promise<unknown>): Promise<boolean> =>
  Promise.race([promise.then(() => true), Promise.resolve().then(() => false)]);

/** Call `onExit` once the driver says the app is not running; returns a stop function. */
function pollProcess({ driver, bundleId, pollMs }: AppWatchInput, onExit: () => void) {
  let checking = false;
  const timer = setInterval(() => {
    if (checking) return;
    checking = true;
    void driver
      .isAppRunning(bundleId)
      .then((running) => {
        if (!running) onExit();
      })
      .catch(() => undefined)
      .finally(() => {
        checking = false;
      });
  }, pollMs);
  return (): void => {
    clearInterval(timer);
  };
}
