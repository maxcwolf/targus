import type { Appearance, ContentSize } from '@targus/core';

import { shellCommand, shellWord, type Adb } from './adb.ts';
import { SettingsJournal } from './settings-journal.ts';

/** Something the device is set to. */
interface DeviceSetting {
  /** What a warning calls it. */
  readonly name: string;
  /** The command that prints it. */
  readonly read: string;
  /** The value in what `read` printed; null when it says nothing that could be put back. */
  readonly parse: (output: string) => string | null;
  readonly write: (value: string) => string;
}

type Namespace = 'global' | 'secure' | 'system';

/** What `settings get` prints of a key that was never set. */
const neverSet = 'null';

const systemSetting = (namespace: Namespace, key: string): DeviceSetting => ({
  name: `${namespace} ${key}`,
  read: shellCommand('settings', 'get', namespace, key),
  parse: (output) => output,
  write: (value) =>
    value === neverSet
      ? shellCommand('settings', 'delete', namespace, key)
      : shellCommand('settings', 'put', namespace, key, value),
});

const nightMode: DeviceSetting = {
  name: 'dark mode',
  read: 'cmd uimode night',
  parse: (output) => /^Night mode: (\w+)$/m.exec(output)?.[1] ?? null,
  write: (value) => shellCommand('cmd', 'uimode', 'night', value),
};

const timeZone: DeviceSetting = {
  name: 'time zone',
  read: 'getprop persist.sys.timezone',
  parse: (output) => (output === '' ? null : output),
  write: (value) => shellCommand('cmd', 'alarm', 'set-timezone', value),
};

/** The languages of one app, `[]` for those of the device. */
const appLocales = (appId: string): DeviceSetting => ({
  name: 'app language',
  read: shellCommand('cmd', 'locale', 'get-app-locales', appId),
  parse: (output) => /\[([\w,-]*)\]\s*$/.exec(output)?.[1] ?? null,
  write: (value) =>
    shellCommand(
      ...['cmd', 'locale', 'set-app-locales', appId],
      ...(value === '' ? [] : ['--locales', value]),
    ),
});

/**
 * The font scale for each text size (ADR 0072). Each step is another scale, and they are those of
 * Android's own Settings where it has one; 2 is the most that Android draws.
 */
export const fontScales: Readonly<Record<ContentSize, string>> = {
  xs: '0.85',
  s: '0.9',
  m: '0.95',
  l: '1.0',
  xl: '1.15',
  xxl: '1.3',
  xxxl: '1.5',
  ax1: '1.6',
  ax2: '1.7',
  ax3: '1.8',
  ax4: '1.9',
  ax5: '2.0',
};

/** What lets a dialog, a banner, the keyboard or a dark or turned screen into a picture. */
const notices: readonly (readonly [Namespace, key: string, value: string])[] = [
  ['global', 'hide_error_dialogs', '1'],
  ['global', 'heads_up_notifications_enabled', '0'],
  ['global', 'stay_on_while_plugged_in', '15'],
  ['secure', 'show_ime_with_hard_keyboard', '0'],
  ['system', 'accelerometer_rotation', '0'],
  ['system', 'user_rotation', '0'],
];

/** React Native reads the second as Reduce Motion. */
const animationScales = [
  'window_animation_scale',
  'transition_animation_scale',
  'animator_duration_scale',
] as const;

const demoAction = 'com.android.systemui.demo';
const demo = (...extras: readonly string[]): string =>
  shellCommand('am', 'broadcast', '-a', demoAction, '-e', 'command', ...extras);

/** A status bar that shows the same on every run (demo mode of Android's System UI). */
export interface DemoStatusBar {
  /** `0941`. */
  readonly hhmm: string;
  readonly batteryLevel: number;
  readonly mobileLevel: number;
}

const isSame = (a: string | null, b: string): boolean =>
  a === b || (a !== null && a.trim() !== '' && Number(a) === Number(b));

/**
 * First in that script: without `adb`, which a cancelled CI job may end at any time, the device tells
 * the shell to end and closes what it writes to. It is to finish all the same.
 */
const goOnWithoutAdb = "trap '' HUP PIPE";

/** Starts a line of the script that puts everything back, for a step that failed. */
const failedStep = 'targus-failed:';

const attemptStep = (name: string, command: string): string =>
  `(${command}) >/dev/null 2>&1 || echo ${shellWord(`${failedStep}${name}`)}`;

/**
 * The settings of one Android device that a capture changes, and what they were before. A command
 * may fail there and still exit with 0, so each setting is read back after its change.
 */
export class AdbSettings {
  private readonly journal: SettingsJournal<string>;

  constructor(
    private readonly adb: Adb,
    /** Hears of a setting that did not take, but does not make the pictures wrong. */
    private readonly warn: (line: string) => void,
  ) {
    this.journal = new SettingsJournal({ kind: 'emulator', id: adb.serial });
  }

  async silenceNotices(): Promise<void> {
    for (const [namespace, key, value] of notices) {
      await this.tryPin(systemSetting(namespace, key), value);
    }
  }

  async stopAnimations(): Promise<void> {
    for (const key of animationScales) await this.tryPin(systemSetting('global', key), '0');
  }

  /** Rejects when the device does not take it: every picture would have the wrong name. */
  setAppearance(appearance: Appearance): Promise<void> {
    return this.pin(nightMode, appearance === 'dark' ? 'yes' : 'no');
  }

  /** Rejects when the device does not take it, as `setAppearance`. */
  setContentSize(contentSize: ContentSize): Promise<void> {
    return this.pin(systemSetting('system', 'font_scale'), fontScales[contentSize]);
  }

  /** US English for the app, and UTC, as on iOS (ADR 0062). The app has to be installed. */
  async pinRegion(appId: string): Promise<void> {
    await this.tryPin(appLocales(appId), 'en-US');
    await this.tryPin(timeZone, 'UTC');
  }

  async showDemoStatusBar({ hhmm, batteryLevel, mobileLevel }: DemoStatusBar): Promise<void> {
    await this.tryPin(systemSetting('global', 'sysui_demo_allowed'), '1');
    const script = [
      demo('enter'),
      demo('clock', '-e', 'hhmm', hhmm),
      demo('battery', '-e', 'level', String(batteryLevel), '-e', 'plugged', 'false'),
      demo('network', '-e', 'wifi', 'show', '-e', 'level', '4', '-e', 'fully', 'true'),
      demo(
        ...['network', '-e', 'mobile', 'show', '-e', 'datatype', 'none'],
        ...['-e', 'level', String(mobileLevel)],
      ),
      demo('notifications', '-e', 'visible', 'false'),
    ].join(' && ');
    await this.orWarn('status bar', () =>
      this.journal.change({
        name: 'status bar',
        readUndo: () => Promise.resolve(demo('exit')),
        make: () => this.adb.shell(script),
      }),
    );
  }

  /**
   * Run `first`, then put every changed setting back, the newest change first, and answer the names
   * of those that failed. All of it is one script: that is quick, and the device finishes it even
   * when a cancelled CI job ends the CLI meanwhile.
   */
  async restore(first: readonly string[]): Promise<readonly string[]> {
    const undos = [...(await this.journal.close())].reverse();
    const steps = [
      ...first.map((command) => `(${command}) >/dev/null 2>&1`),
      ...undos.map(([name, undo]) => attemptStep(name, undo)),
    ];
    if (steps.length === 0) return [];
    const output = await this.adb.shell([goOnWithoutAdb, ...steps].join('; ')).catch(() => null);
    if (output === null) return undos.map(([name]) => name);
    return output
      .split(/\r?\n/)
      .filter((line) => line.startsWith(failedStep))
      .map((line) => line.slice(failedStep.length).trim());
  }

  private tryPin(setting: DeviceSetting, value: string): Promise<void> {
    return this.orWarn(setting.name, () => this.pin(setting, value));
  }

  private async orWarn(name: string, change: () => Promise<void>): Promise<void> {
    try {
      await change();
    } catch (error) {
      if (this.journal.isClosed) throw error;
      const why = error instanceof Error ? error.message : String(error);
      this.warn(`warning: could not set ${name}, so captures may differ between runs: ${why}`);
    }
  }

  private pin({ name, read, parse, write }: DeviceSetting, value: string): Promise<void> {
    return this.journal.change({
      name,
      readUndo: async () => {
        const output = await this.adb.shell(read);
        const before = parse(output);
        if (before === null) throw new Error(`\`${read}\` answered "${output}"`);
        return write(before);
      },
      make: async () => {
        const output = await this.adb.shell(`${write(value)} >/dev/null && ${read}`);
        if (isSame(parse(output), value)) return;
        const { serial } = this.adb;
        throw new Error(`${serial} did not take ${value} for ${name}: it says "${output}"`);
      },
    });
  }
}
