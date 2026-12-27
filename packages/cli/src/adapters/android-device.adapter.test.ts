import { gestureHandleRegions } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { Adb } from './adb.ts';
import { describeAndroid, parseDensity, waitUntilBooted } from './android-device.adapter.ts';
import { FakeAndroid, untouched } from './android-device.fake.ts';

const screen = { width: 1080, height: 2400 };

/** The emulator 5554 in this state, whose AVD is called `Pixel_7`. */
function emulator(state: Readonly<Record<string, string>> = {}) {
  const device = new FakeAndroid({ ...untouched, ...state });
  device.answers.set('emu avd name', 'Pixel_7\r\nOK\r\n');
  return { device, adb: new Adb('emulator-5554', device.exec) };
}

describe('describeAndroid', () => {
  it('names the emulator and its system, and what that draws over the app', async () => {
    const facts = await describeAndroid(emulator().adb);

    expect(facts).toMatchObject({
      name: 'Pixel 7',
      runtime: 'Android 16 (API 36)',
      pixelRatio: 2.625,
    });
    expect(facts.systemRegions?.(screen)).toEqual(gestureHandleRegions(screen, 420));
  });

  it('names a phone by its model', async () => {
    const { device } = emulator();
    const facts = await describeAndroid(new Adb('R5CT1234ABC', device.exec));
    expect(facts.name).toBe('sdk_gphone64_x86_64');
  });

  it('leaves out no part of a screen with buttons, or of an unknown density', async () => {
    const buttons = await describeAndroid(emulator({ 'secure navigation_mode': '0' }).adb);
    expect(buttons.systemRegions?.(screen)).toEqual([]);
    const unknown = await describeAndroid(emulator({ density: '' }).adb);
    expect(unknown).toMatchObject({ pixelRatio: null });
    expect(unknown.systemRegions?.(screen)).toEqual([]);
  });
});

describe('parseDensity', () => {
  it('goes by what somebody set, over the screen’s own', () => {
    expect(parseDensity('Physical density: 420')).toBe(420);
    expect(parseDensity('Physical density: 420\nOverride density: 480')).toBe(480);
    expect(parseDensity('')).toBeNull();
  });
});

describe('waitUntilBooted', () => {
  it('waits for an emulator that is starting', async () => {
    const { device, adb } = emulator({ 'prop sys.boot_completed': '' });
    const slept: number[] = [];
    await waitUntilBooted(adb, (ms) => {
      if (slept.push(ms) === 3) device.set('prop sys.boot_completed', '1');
      return Promise.resolve();
    });

    expect(slept).toEqual([2000, 2000, 2000]);
    expect(device.calls[0]).toEqual(['wait-for-device']);
  });

  it('gives up after five minutes', async () => {
    const { adb } = emulator({ 'prop sys.boot_completed': '0' });
    await expect(waitUntilBooted(adb, () => Promise.resolve())).rejects.toThrow(
      'the emulator emulator-5554 did not finish starting',
    );
  });

  it('refuses an Android without a language for each app', async () => {
    await expect(
      waitUntilBooted(emulator({ 'prop ro.build.version.sdk': '32' }).adb),
    ).rejects.toThrow('targus needs Android 13 (API 33) or later, and emulator-5554 has API 32');
  });
});
