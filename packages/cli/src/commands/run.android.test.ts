import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { TargusError } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from '../config.ts';
import { writeFixtureCapture } from '../fixtures/fixture-capture.ts';
import type { ProjectConfig } from '../project-config.ts';
import { createFakeTargusApi, type FakeTargusApi } from '../run/targus-api.fake.ts';
import { FakeEmulator } from './capture-android.fake.ts';
import type { DeviceOptions } from './capture-device.ts';
import { captureDevices } from './capture-devices.ts';
import { eachDevice, fakeRunDeps } from './run.fake.ts';
import { runRun, type RunCommandDeps, type RunCommandOptions } from './run.ts';

const config = { ...loadConfig({}), token: 'tok', ci: {} };

let dir: string;
let api: FakeTargusApi;
let lines: string[];
let emulator: FakeEmulator;

const options = (overrides: Partial<RunCommandOptions> = {}): RunCommandOptions => ({
  ...{ apiUrl: 'http://localhost:8787', baseBranch: 'main', port: 7007 },
  ...{ settle: 300, stabilityGap: 150, renderTimeout: 1000, connectTimeout: 1000, attempts: 1 },
  app: path.join(dir, 'app.apk'),
  ...overrides,
});

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-run-android-'));
  await writeFile(path.join(dir, 'app.apk'), 'PK');
  api = createFakeTargusApi();
  lines = [];
  emulator = new FakeEmulator([{ id: 'a--one', title: 'A', name: 'One' }]);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const run = (flags: Partial<RunCommandOptions> = {}, overrides: Partial<RunCommandDeps> = {}) =>
  runRun(
    options(flags),
    config,
    fakeRunDeps(dir, api, (line) => lines.push(line), {
      captureDevices: (requests) => captureDevices(requests, emulator.deps()),
      ...overrides,
    }),
  );

describe('targus run of an Android app', () => {
  it('publishes a build of its own for the platform', async () => {
    const { builds, exitCode } = await run();

    expect(exitCode).toBe(0);
    expect(builds).toHaveLength(1);
    expect(api.callsOf('createBuild')[0]?.request).toMatchObject({
      ...{ platform: 'android', target: '', device: 'Pixel 7', runtime: 'Android 16 (API 36)' },
      ...{ pixelRatio: 2.625, appearance: 'light' },
    });
    expect(emulator.lines[0]).toBe('beta');
  });

  it('is kept apart when it is dark, and says how to run it alone', async () => {
    emulator.driver.install = () => Promise.reject(new Error('no space left'));

    await expect(run({ appearance: 'dark' })).rejects.toThrow('no space left');
    expect(api.callsOf('skipReview')[0]?.request).toMatchObject({
      ...{ platform: 'android', target: 'dark', outcome: 'failed' },
    });
  });
});

describe('targus run of an iOS and an Android app', () => {
  const both: ProjectConfig = {
    platforms: {
      ios: { app: 'A.app', devices: [{ name: 'iPhone 16' }] },
      android: { app: 'app.apk' },
    },
  };
  const loadProjectConfig = () => Promise.resolve(both);

  it('gives the emulator none of the simulators that are for iOS', async () => {
    const captured: DeviceOptions[] = [];
    const captureEach = eachDevice(async (device) => {
      captured.push(device);
      await writeFixtureCapture(device.out, 'base', device.appearance);
    });
    const deps = { loadProjectConfig, captureDevices: captureEach };

    await run({ app: 'B.app', simulators: 2 }, deps);

    expect(captured.map(({ platform = 'ios', simulators }) => [platform, simulators])).toEqual([
      ['ios', 2],
      ['android', undefined],
    ]);
  });

  it('says how to go on without Android when that is not ready', async () => {
    const missing = new TargusError('bad_request', 'no Android emulator is running: start one');
    const checkAndroid = () => Promise.reject(missing);

    await expect(run({ app: 'B.app' }, { loadProjectConfig, checkAndroid })).rejects.toThrow(
      'no Android emulator is running: start one\n  To run without Android, pass --platform ios',
    );
    await expect(run({}, { checkAndroid })).rejects.toThrow(/start one$/);
  });
});
