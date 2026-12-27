import { beforeEach, describe, expect, it } from 'vitest';

import { encodeSolidPng } from '../capture/solid-png.fake.ts';
import type { AdbDriver } from './adb.adapter.ts';
import { driverOf, FakeAndroid, prepareWith } from './android-device.fake.ts';
import { ExecError } from './exec.adapter.ts';

const serial = 'emulator-5554';
const id = 'co.example.app';

let device: FakeAndroid;
let warnings: string[];
let driver: AdbDriver;

beforeEach(() => {
  device = new FakeAndroid();
  warnings = [];
  driver = driverOf(device, warnings);
});

describe('AdbDriver before a capture', () => {
  it('sets everything the system draws or decides for the app', async () => {
    await prepareWith(driver);

    expect(warnings).toEqual([]);
    expect(device.state).toMatchObject({
      ...{ night: 'no', zone: 'UTC', locales: 'en-US', pid: '4242' },
      demo: 'enter clock battery network network notifications',
      'global window_animation_scale': '0',
      'global transition_animation_scale': '0',
      'global animator_duration_scale': '0',
      'global hide_error_dialogs': '1',
      'global heads_up_notifications_enabled': '0',
      'global stay_on_while_plugged_in': '15',
      'global sysui_demo_allowed': '1',
      'secure show_ime_with_hard_keyboard': '0',
      'system accelerometer_rotation': '0',
      'system user_rotation': '0',
      'system font_scale': '1.0',
    });
    expect(device.commands).toContain(
      'am broadcast -a com.android.systemui.demo -e command clock -e hhmm 0941',
    );
    expect(device.commands).toContain('wm dismiss-keyguard');
  });

  it('installs the APK and starts it, with its localhost leading to this machine', async () => {
    await prepareWith(driver);

    expect(device.calls).toContainEqual(['install', '-r', '-t', '-g', '/repo/app.apk']);
    expect(device.calls).toContainEqual(['reverse', 'tcp:7007', 'tcp:7007']);
    expect(device.commands.slice(-2)).toEqual([
      `am start -W -n ${id}/.MainActivity`,
      `pidof ${id}`,
    ]);
  });

  it('leads both the usual port and its own to a channel on another port', async () => {
    await driverOf(device, warnings, 7010).launch(id);

    expect(device.calls.filter(([command]) => command === 'reverse')).toEqual([
      ['reverse', 'tcp:7007', 'tcp:7010'],
      ['reverse', 'tcp:7010', 'tcp:7010'],
    ]);
  });

  it('goes on when only the screen could not be woken', async () => {
    device.fail = 'dismiss-keyguard';
    await driver.silenceSystemNotices();
    expect(warnings).toEqual([expect.stringMatching(/^warning: could not wake the screen/)]);
  });
});

describe('AdbDriver and the app', () => {
  it('stops it for a change of a setting, and shows the pinned status bar again', async () => {
    await prepareWith(driver);
    device.set('demo', '');

    await driver.setAppearance('dark');

    expect(device.state).not.toHaveProperty('pid');
    expect(device.state.demo).toContain('clock');
    // Stopped by us, which is no crash.
    expect(await driver.isAppRunning(id)).toBe(true);
  });

  it('knows whether its process is there, and takes another one for an exit', async () => {
    expect(await driver.isAppRunning(id)).toBe(true);
    await driver.launch(id);
    expect(await driver.isAppRunning(id)).toBe(true);

    device.set('pid', '9999');
    expect(await driver.isAppRunning(id)).toBe(false);
    device.forget('pid');
    expect(await driver.isAppRunning(id)).toBe(false);
  });

  it('calls it running when the device does not answer', async () => {
    await driver.launch(id);
    device.fail = 'pidof';
    expect(await driver.isAppRunning(id)).toBe(true);
  });

  it.each([0, 1])('says why Android does not start it when `am` exits with %i', async (status) => {
    device.stuckWith = status;
    await expect(driver.launch(id)).rejects.toThrow(
      `Android did not start ${id}: Error: Activity not started`,
    );
  });

  it('quotes a failure of `am` itself, which says nothing of an error', async () => {
    device.fail = 'am start';
    await expect(driver.launch(id)).rejects.toThrow(
      `Android did not start ${id}: failed: am start -W -n ${id}/.MainActivity`,
    );
  });
});

describe('AdbDriver and what an app is started by', () => {
  it('starts the first of several icons, also one with a $ in its name', async () => {
    device.launchers = ['.Main$Alias', 'leakcanary.LeakActivity'];
    await driver.launch(id);
    expect(device.commands).toContain(`am start -W -n ${id}/.Main$Alias`);
  });

  it('refuses an app without one', async () => {
    device.launchers = [];
    await expect(driver.launch(id)).rejects.toThrow(
      `${id} has no activity that the launcher shows (No activities found)`,
    );
  });

  it('says at once that the app ended while it started, and why', async () => {
    device.crashesAtStart = true;
    device.answers.set('get-state', 'device');
    device.answers.set(
      'logcat',
      [
        '12-26 10:00:00.0  4242  4242 E AndroidRuntime: FATAL EXCEPTION: main',
        `12-26 10:00:00.0  4242  4242 E AndroidRuntime: Process: ${id}, PID: 4242`,
        '12-26 10:00:00.0  4242  4242 E AndroidRuntime: java.lang.UnsatisfiedLinkError: no hermes',
        '12-26 10:00:00.0   901   901 E AndroidRuntime: of another app',
      ].join('\n'),
    );

    const failure = driver.launch(id);

    await expect(failure).rejects.toThrow(`the app ${id} exited while it started, probably a cr`);
    await expect(failure).rejects.toThrow('UnsatisfiedLinkError: no hermes');
    await expect(failure).rejects.not.toThrow('of another app');
  });

  it('does not take a device that does not answer for a crash', async () => {
    device.fail = 'pidof';
    await driver.launch(id);
    expect(await driver.isAppRunning(id)).toBe(true);
  });
});

describe('AdbDriver.explainExit', () => {
  const fatal = '12-26 10:00:00.0  4242  4242 E AndroidRuntime: FATAL EXCEPTION: main';
  const other = '12-26 10:00:00.0   901   901 E AndroidRuntime: of another app';
  const named = `12-26 10:00:00.0  4243  4243 E AndroidRuntime: Process: ${id}, PID: 4243`;

  beforeEach(async () => {
    device.answers.set('get-state', 'device');
    await driver.launch(id);
  });

  it('quotes what the log of the device says of the app since its start', async () => {
    device.answers.set('logcat', [fatal, other, named].join('\n'));

    const said = await driver.explainExit(id);

    expect(said).toContain('FATAL EXCEPTION');
    expect(said).toContain('PID: 4243');
    expect(said).not.toContain('another app');
    expect(device.calls).toContainEqual(['logcat', '-b', 'crash', '-d', '-T', '1700000000.000']);
  });

  it('quotes at most 15 lines, and names the command when there is none', async () => {
    device.answers.set('logcat', `${fatal}\n`.repeat(40));
    expect((await driver.explainExit(id)).split('\n')).toHaveLength(16);
    device.answers.set('logcat', '');
    expect(await driver.explainExit(id)).toBe(
      `look for its crash report with \`adb -s ${serial} logcat -b crash -d\``,
    );
  });

  it('says that the emulator is gone', async () => {
    device.answers.set('get-state', new ExecError('gone', `device '${serial}' not found`));
    expect(await driver.explainExit(id)).toBe(`the emulator ${serial} went away`);
  });
});

describe('AdbDriver.screenshot', () => {
  const png = Buffer.from(encodeSolidPng(4, 8, [255, 255, 255, 255]));

  it('answers the picture', async () => {
    device.answers.set('exec-out', png);
    expect(Buffer.from(await driver.screenshot()).equals(png)).toBe(true);
    expect(device.calls).toEqual([['exec-out', 'screencap -p 2>/dev/null']]);
  });

  it.each([
    ['a warning before it', Buffer.concat([Buffer.from('[Warning] Multiple displays\n'), png])],
    ['half of one', png.subarray(0, png.length - 5)],
    ['nothing', Buffer.alloc(0)],
  ])('never answers %s', async (_what, bytes) => {
    device.answers.set('exec-out', bytes);
    await expect(driver.screenshot()).rejects.toThrow('returned no usable screenshot');
  });
});

describe('AdbDriver.install', () => {
  it.each([
    [
      'INSTALL_FAILED_NO_MATCHING_ABIS: Failed to extract native libraries, res=-113',
      'the APK has no code for this emulator (x86_64): build it with -PreactNativeArchitectures=x86_64',
    ],
    [
      `INSTALL_FAILED_UPDATE_INCOMPATIBLE: Existing package ${id} signatures do not match`,
      `with \`adb -s ${serial} uninstall ${id}\`, which deletes its data`,
    ],
    [
      'INSTALL_FAILED_VERSION_DOWNGRADE: Downgrade detected',
      'uninstall <application id>`, which deletes its data',
    ],
    ['INSTALL_FAILED_INSUFFICIENT_STORAGE', 'Failure [INSTALL_FAILED_INSUFFICIENT_STORAGE]'],
  ])('says what to do about %s', async (code, advice) => {
    const said = `adb: failed to install app.apk: Failure [${code}]`;
    device.answers.set('install', new ExecError('adb failed', said));

    await expect(driver.install('app.apk')).rejects.toThrow(advice);
    expect(device.calls.flat()).not.toContain('uninstall');
  });

  it('takes a failure that adb reports with exit code 0 for one', async () => {
    device.answers.set('install', 'Failure [INSTALL_PARSE_FAILED_NO_CERTIFICATES]');
    await expect(driver.install('app.apk')).rejects.toThrow('INSTALL_PARSE_FAILED_NO_CERTIFICATES');
  });
});
