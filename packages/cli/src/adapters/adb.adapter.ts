import {
  TargusError,
  type Appearance,
  type ContentSize,
  type DeviceDriver,
  type StatusBarOverrides,
} from '@targus/core';

import { AppExitedError } from '../capture/app-watch.ts';
import { isWholePng } from '../capture/png.ts';
import { endedWith, shellCommand, type Adb } from './adb.ts';
import { installFailure } from './adb-install-errors.ts';
import { AdbSettings, type DemoStatusBar } from './adb-settings.ts';
import { waitUntilBooted } from './android-device.adapter.ts';
import { ExecError } from './exec.adapter.ts';
import { defaultPort } from './simulators.adapter.ts';

const seconds = 1000;
const minutes = 60 * seconds;
const installTimeoutMs = 5 * minutes;
const launchTimeoutMs = 2 * minutes;

/** The most lines of a crash report that an error quotes. */
const crashLines = 15;

export interface AdbDriverOptions {
  readonly adb: Adb;
  /** Where the channel listens on this machine. */
  readonly channelPort: number;
  readonly sleep: (ms: number) => Promise<void>;
  readonly warn: (line: string) => void;
}

/** What ends the output of a start that failed: `am` exits with 1 for that only since Android 16. */
const startFailed = 'Error';

/** The app that was launched last. */
interface LaunchedApp {
  readonly id: string;
  /** Null until it is known: a new start must not look like an exit to whoever polls. */
  pid: string | null;
  /** The device's own clock before the start, in seconds, for its log. */
  startedAt: string | null;
}

/**
 * `DeviceDriver` for one Android emulator that the user or CI has started, driven over `adb` from
 * this machine (ADR 0072). In beta: written from the documentation and the source of Android.
 *
 * Android ends the screen of a running app when the text size changes, and Storybook starts over
 * with its first story. So a change of a setting stops the app, which is to be launched again.
 */
export class AdbDriver implements DeviceDriver {
  /** What did not work and may show in the captures. */
  readonly warnings: string[] = [];
  private readonly adb: Adb;
  private readonly settings: AdbSettings;
  private readonly forwarded = new Set<number>();
  private app: LaunchedApp | null = null;
  private statusBar: DemoStatusBar | null = null;
  private isRegionPinned = false;
  private ended = false;

  constructor(private readonly options: AdbDriverOptions) {
    this.adb = options.adb;
    this.settings = new AdbSettings(options.adb, (line) => {
      this.warnOf(line);
    });
  }

  /** Waits for an emulator that is starting; it starts none itself. */
  boot(): Promise<void> {
    return waitUntilBooted(this.adb, this.options.sleep);
  }

  /** `-g` grants the permissions that an app asks for at runtime, whose dialog would cover a story. */
  async install(appPath: string): Promise<void> {
    try {
      const output = await this.adb.text(['install', '-r', '-t', '-g', appPath], installTimeoutMs);
      if (output.includes('Failure [')) throw new ExecError(output, output);
    } catch (error) {
      if (!(error instanceof ExecError)) throw error;
      const abi = await this.adb.shell('getprop ro.product.cpu.abi').catch(() => '');
      throw installFailure(error, { serial: this.adb.serial, abi });
    }
  }

  /**
   * Android hands an app no environment, so there is none to pass. The app connects to `localhost`,
   * and `adb reverse` leads from there to this machine: from the port Storybook uses by itself, so
   * that a run on another port needs no other APK, and from the channel's, for an app set to it.
   */
  async launch(bundleId: string): Promise<void> {
    if (this.ended) throw new Error('the capture has ended: its app is not started again');
    const app: LaunchedApp = { id: bundleId, pid: null, startedAt: null };
    this.app = app;
    await this.stopApp();
    if (!this.isRegionPinned) await this.settings.pinRegion(bundleId);
    this.isRegionPinned = true;
    await this.forward(defaultPort);
    await this.forward(this.options.channelPort);
    app.startedAt = await this.adb.shell('date +%s').catch(() => null);
    await this.start(bundleId);
    try {
      app.pid = await this.pidOf(bundleId);
    } catch (error) {
      // Any other failure says nothing of the app.
      if (!endedWith(error, 1)) return;
      const why = await this.explainExit(bundleId);
      throw new AppExitedError(bundleId, 'exited', 'while it started', why);
    }
  }

  /** Android starts an app that died again by itself, so another process than ours is an exit too. */
  async isAppRunning(bundleId: string): Promise<boolean> {
    const { app } = this;
    if (app?.id !== bundleId || app.pid === null) return true;
    const launched = app.pid;
    try {
      const pid = await this.pidOf(bundleId);
      return pid === launched || this.app?.pid !== launched;
    } catch (error) {
      return !endedWith(error, 1) || this.app?.pid !== launched;
    }
  }

  /** The device's own words on why the app is gone. */
  async explainExit(bundleId: string): Promise<string> {
    const isThere = await this.adb.text(['get-state']).then(
      (state) => state === 'device',
      () => false,
    );
    if (!isThere) return `the emulator ${this.adb.serial} went away`;
    const { pid = null, startedAt = null } = this.app ?? {};
    const command = `adb -s ${this.adb.serial} logcat -b crash -d`;
    // Without a fraction `-T` takes the time for a number of lines.
    const since = startedAt === null ? [] : ['-T', `${startedAt}.000`];
    const log = await this.adb.text(['logcat', '-b', 'crash', '-d', ...since]).catch(() => '');
    // One that ended while it started is known by what Android wrote of it only.
    const pids = [...log.matchAll(/Process: (\S+), PID: (\d+)/g)].flatMap(([, name, died = '']) =>
      name === bundleId ? [died] : [],
    );
    if (pid !== null) pids.push(pid);
    const isOurs = (line: string): boolean =>
      line.includes(bundleId) || line.split(/\s+/).some((word) => pids.includes(word));
    const lines = log.split(/\r?\n/).filter(isOurs).slice(0, crashLines);
    if (lines.length === 0) return `look for its crash report with \`${command}\``;
    return `\`${command}\` says:\n${lines.map((line) => `  ${line}`).join('\n')}`;
  }

  /** Also wakes the screen: a picture of one that is off is black. */
  async silenceSystemNotices(): Promise<void> {
    await this.settings.silenceNotices();
    await this.adb
      .shell('input keyevent KEYCODE_WAKEUP && wm dismiss-keyguard')
      .catch((error: unknown) => {
        const why = error instanceof Error ? error.message : String(error);
        this.warnOf(`warning: could not wake the screen, so captures may be black: ${why}`);
      });
  }

  async setAppearance(appearance: Appearance): Promise<void> {
    await this.stopApp();
    await this.settings.setAppearance(appearance);
    await this.showStatusBarAgain();
  }

  async setContentSize(contentSize: ContentSize): Promise<void> {
    await this.stopApp();
    await this.settings.setContentSize(contentSize);
    await this.showStatusBarAgain();
  }

  reduceMotion(): Promise<void> {
    return this.settings.stopAnimations();
  }

  async setStatusBar({ time, batteryLevel, cellularBars }: StatusBarOverrides): Promise<void> {
    const hhmm = time.replace(':', '').padStart(4, '0');
    this.statusBar = { hhmm, batteryLevel, mobileLevel: cellularBars };
    await this.settings.showDemoStatusBar(this.statusBar);
  }

  /** The app stays installed, and the emulator on. */
  async restore(): Promise<void> {
    this.ended = true;
    const stop = this.app === null ? [] : [shellCommand('am', 'force-stop', this.app.id)];
    const failed = await this.settings.restore(stop);
    for (const port of this.forwarded) {
      await this.adb.text(['reverse', '--remove', `tcp:${port}`]).catch(() => undefined);
    }
    if (failed.length === 0) return;
    this.options.warn(
      `warning: could not put back on emulator ${this.adb.serial}: ${failed.join(', ')}`,
    );
  }

  /**
   * `exec-out` mixes the warnings of `screencap` into the picture, and hides whether it failed: the
   * first go to nowhere, and a picture that is not whole is an error.
   */
  async screenshot(): Promise<Uint8Array> {
    const bytes = await this.adb.bytes(['exec-out', 'screencap -p 2>/dev/null']);
    if (isWholePng(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    throw new Error(`the emulator returned no usable screenshot (${bytes.length} bytes)`);
  }

  /** The emulator belongs to whoever started it, so it is only put back as it was. */
  shutdown(): Promise<void> {
    return this.restore();
  }

  /**
   * Start the activity behind the app's icon by its own name. Asked for by the id of the app alone,
   * Android finds only one of the category DEFAULT, which that of an icon does not have.
   */
  private async start(bundleId: string): Promise<void> {
    const listed = await this.adb.shell(
      shellCommand(
        ...['cmd', 'package', 'query-activities', '--components'],
        ...['-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER'],
        ...['-p', bundleId],
      ),
    );
    const activity = listed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.startsWith(`${bundleId}/`));
    if (activity === undefined) {
      const what = `${bundleId} has no activity that the launcher shows (${listed})`;
      throw new TargusError('bad_request', `Android cannot start the app: ${what}`);
    }
    const start = shellCommand('am', 'start', '-W', '-n', activity);
    const output = await this.adb.shell(`(${start}) 2>&1 || echo ${startFailed}`, launchTimeoutMs);
    if (!new RegExp(`^${startFailed}\\b`, 'm').test(output)) return;
    const why = /^Error: .*$/m.exec(output)?.[0] ?? output;
    throw new TargusError('internal', `Android did not start ${bundleId}: ${why}`);
  }

  private warnOf(line: string): void {
    this.warnings.push(line);
    this.options.warn(line);
  }

  private async stopApp(): Promise<void> {
    const { app } = this;
    if (app === null) return;
    app.pid = null;
    await this.adb.shell(shellCommand('am', 'force-stop', app.id));
  }

  /** A change of a setting may start System UI anew, without its demo mode. */
  private async showStatusBarAgain(): Promise<void> {
    if (this.statusBar !== null) await this.settings.showDemoStatusBar(this.statusBar);
  }

  private async forward(port: number): Promise<void> {
    if (port === 0 || this.forwarded.has(port)) return;
    this.forwarded.add(port);
    await this.adb.text(['reverse', `tcp:${port}`, `tcp:${this.options.channelPort}`]);
  }

  private pidOf(bundleId: string): Promise<string> {
    return this.adb.shell(shellCommand('pidof', bundleId));
  }
}
