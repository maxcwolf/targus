import { beforeEach, describe, expect, it } from 'vitest';

import type { AdbDriver } from './adb.adapter.ts';
import {
  driverOf,
  FakeAndroid,
  preparation,
  prepareWith,
  untouched,
  type AndroidState,
} from './android-device.fake.ts';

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

/** The state without the app's languages: an empty list, which is put back, is as good as none. */
function settled(): AndroidState {
  return Object.fromEntries(
    Object.entries(device.state).filter(([name, value]) => name !== 'locales' || value !== ''),
  );
}

describe('AdbDriver.restore', () => {
  it('leaves the device as it was, also what was never set, in one script', async () => {
    await prepareWith(driver);
    await driver.setAppearance('dark');
    await driver.setContentSize('ax5');
    device.calls.length = 0;

    await driver.restore();

    expect(settled()).toEqual(untouched);
    expect(device.calls.map(([command]) => command)).toEqual(['shell', 'reverse']);
    expect(device.calls[1]).toEqual(['reverse', '--remove', 'tcp:7007']);
    expect(warnings).toEqual([]);
  });

  it.each(preparation.map((_step, count) => count))(
    'does so when the run ends after %i steps of its preparation',
    async (count) => {
      for (const step of preparation.slice(0, count)) await step(driver);

      await driver.restore();

      expect(settled()).toEqual(untouched);
    },
  );

  it.each([
    'window_animation_scale 0',
    'hide_error_dialogs 1',
    'uimode night no',
    'font_scale 1.0',
    'hhmm',
    'set-app-locales',
    'set-timezone UTC',
    'am start',
  ])('does so when `%s` fails', async (text) => {
    device.fail = text;
    await prepareWith(driver).catch(() => undefined);
    device.fail = '';

    await driver.restore();

    expect(settled()).toEqual(untouched);
  });
});

describe('AdbDriver.restore, when it is not plain', () => {
  it('puts back everything else when one of them fails, and says which', async () => {
    await prepareWith(driver);
    device.fail = 'accelerometer_rotation 1';

    await driver.restore();

    expect(device.state).toMatchObject({ night: 'auto', 'system font_scale': '1.15' });
    expect(warnings).toEqual([
      `warning: could not put back on emulator ${serial}: system accelerometer_rotation`,
    ]);
  });

  it('finishes on the device when `adb` ends in the middle of it', async () => {
    await prepareWith(driver);
    device.hangUpAt = 'am force-stop';

    await driver.restore();

    expect(settled()).toEqual(untouched);
  });

  it('puts back a value with quotes in it as a value, and not as a command', async () => {
    const odd = "1'; store injected yes; echo '";
    device.set('global window_animation_scale', odd);
    await driver.reduceMotion();

    await driver.restore();

    expect(device.state['global window_animation_scale']).toBe(odd);
    expect(device.state).not.toHaveProperty('injected');
  });

  it('changes and starts nothing afterwards, and leaves the emulator on', async () => {
    await prepareWith(driver);
    await driver.shutdown();

    await expect(driver.setAppearance('dark')).rejects.toThrow('its emulator is left alone');
    await expect(driver.launch(id)).rejects.toThrow('the capture has ended');
    expect(device.calls.flat()).not.toContain('kill');
  });
});

describe('AdbDriver and a setting that the device does not take', () => {
  it('ends the run when every picture would have the wrong name', async () => {
    device.ignore = 'uimode night yes';
    await expect(driver.setAppearance('dark')).rejects.toThrow(
      `${serial} did not take yes for dark mode`,
    );
    device.ignore = 'put system font_scale';
    await expect(driver.setContentSize('ax5')).rejects.toThrow('did not take 2.0 for system font');
  });

  it('warns about any other, once, and remembers it for the summary', async () => {
    device.ignore = 'put secure show_ime';
    await prepareWith(driver);

    expect(warnings).toEqual([
      expect.stringMatching(/^warning: could not set secure show_ime_with_hard_keyboard, so/),
    ]);
    expect(driver.warnings).toEqual(warnings);
  });

  it('notices a language and a time zone that were not taken', async () => {
    device.ignore = 'set-';
    await driver.launch(id);

    expect(warnings).toEqual([
      expect.stringMatching(/^warning: could not set app language,/),
      expect.stringMatching(/^warning: could not set time zone,/),
    ]);
  });

  it('does not change what it could not read', async () => {
    device.fail = 'settings get global hide_error_dialogs';
    await driver.silenceSystemNotices();

    expect(device.state).not.toHaveProperty('global hide_error_dialogs');
    expect(warnings).toEqual([expect.stringContaining('so it is not changed')]);
  });
});
