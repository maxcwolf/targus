import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FakeAndroid } from '../adapters/android-device.fake.ts';
import { checkAndroid } from './prepare-android.ts';

let dir: string;
let device: FakeAndroid;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-prepare-'));
  await writeFile(path.join(dir, 'app.apk'), 'PK');
  device = new FakeAndroid();
  device.answers.set('devices', 'List of devices attached\nemulator-5554 device\n');
  device.answers.set('emu avd name', 'Pixel_7\nOK\n');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('checkAndroid', () => {
  it('finds the emulator and checks the app, and says that this is beta', async () => {
    const target = {
      app: path.join(dir, 'app.apk'),
      bundleId: 'co.example.app',
      device: 'Pixel 7',
    };

    expect(await checkAndroid(target, device.exec)).toEqual({
      ...{ serial: 'emulator-5554', name: 'Pixel 7', bundleId: 'co.example.app' },
      isDebugBuild: false,
      notes: [expect.stringMatching(/^Android support is beta: see http.*#what-is-not-verified$/)],
    });
  });

  it('changes nothing on the device', async () => {
    const before = device.state;
    await checkAndroid(
      { app: path.join(dir, 'app.apk'), bundleId: 'co.example.app', device: 'emulator-5554' },
      device.exec,
    );
    expect(device.state).toEqual(before);
  });
});
