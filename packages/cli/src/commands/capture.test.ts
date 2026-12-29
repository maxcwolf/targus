import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  createFakeClock,
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  type FakeDeviceDriver,
  type FakeStorybookChannel,
} from '@targus/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Exec } from '../adapters/exec.adapter.ts';
import { writeFakeApp } from '../capture/app-bundle.fake.ts';
import { encodeSolidPng } from '../capture/solid-png.fake.ts';
import { portOf } from './capture.fake.ts';
import { formatCaptureSummary } from './capture-output.ts';
import {
  captureDepsFor,
  defaultCaptureDeps,
  runCapture,
  type CaptureCommandDeps,
  type CaptureCommandOptions,
} from './capture.ts';

const white = encodeSolidPng(2, 2, [255, 255, 255, 255]);
const black = encodeSolidPng(2, 2, [0, 0, 0, 255]);
const index = [
  { id: 'a--one', title: 'A', name: 'One' },
  { id: 'b--two', title: 'B', name: 'Two' },
  { id: 'c--three', title: 'C', name: 'Three' },
];

const preparedDevice = [
  { method: 'boot' },
  { method: 'silenceSystemNotices' },
  { method: 'reduceMotion' },
  { method: 'setAppearance', appearance: 'light' },
  { method: 'setContentSize', contentSize: 'l' },
  { method: 'setStatusBar', overrides: { time: '9:41', batteryLevel: 100, cellularBars: 4 } },
  { method: 'install', appPath: expect.stringMatching(/Example\.app$/) as string },
  { method: 'launch', bundleId: 'co.example.app', env: {} },
];

let dir: string;
let driver: FakeDeviceDriver;
let channel: FakeStorybookChannel;
let lines: string[];
let execCalls: (readonly string[])[];

function deps(plutilOutput = 'co.example.app\n'): CaptureCommandDeps {
  const clock = createFakeClock();
  const exec: Exec = (file, args) => {
    execCalls.push([file, ...args]);
    return Promise.resolve({ stdout: Buffer.from(plutilOutput), stderr: '' });
  };
  return {
    exec,
    clock,
    sleep: (ms) => {
      clock.advance(ms);
      return Promise.resolve();
    },
    log: (line) => lines.push(line),
    openPort: () => Promise.resolve(portOf(channel)),
    createDriver: () => driver,
    describeSimulator: () =>
      Promise.resolve({
        ...{ name: 'iPhone 17', runtime: 'iOS 26.0', deviceType: 'iPhone-17' },
        ...{ pixelRatio: 3, isIpad: false },
      }),
    appPollMs: 5,
  };
}

function options(overrides: Partial<CaptureCommandOptions> = {}): CaptureCommandOptions {
  return {
    simulator: { udid: 'SIM' },
    app: path.join(dir, 'Example.app'),
    out: path.join(dir, 'out'),
    appearance: 'light',
    port: 7007,
    settle: 300,
    stabilityGap: 150,
    renderTimeout: 10000,
    attempts: 2,
    connectTimeout: 60000,
    ...overrides,
  };
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-capture-'));
  await writeFakeApp(path.join(dir, 'Example.app'));
  driver = createFakeDeviceDriver();
  channel = createFakeStorybookChannel(index);
  lines = [];
  execCalls = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('runCapture', () => {
  it('prepares the device, captures every story and writes the output', async () => {
    channel.setOutcome('c--three', { kind: 'error', message: 'No QueryClient set' });
    // a: stable white. b: never settles (white/black twice).
    driver.queueScreenshots(white, white, white, white, black, black, white);

    const manifest = await runCapture(options(), deps());

    expect(execCalls).toEqual([
      [
        'plutil',
        '-extract',
        'CFBundleIdentifier',
        'raw',
        '-o',
        '-',
        path.join(dir, 'Example.app/Info.plist'),
      ],
    ]);
    expect(driver.calls.slice(0, preparedDevice.length)).toEqual(preparedDevice);
    expect(manifest.summary).toMatchObject({
      device: { udid: 'SIM', appearance: 'light', name: 'iPhone 17', runtime: 'iOS 26.0' },
      app: { bundleId: 'co.example.app', path: path.join(dir, 'Example.app') },
      storyCount: 3,
      captured: 2,
      failed: 1,
      unstable: ['b--two'],
      blank: ['a--one', 'b--two'],
    });
    expect((await readdir(path.join(dir, 'out'))).sort()).toEqual([
      'a--one.png',
      'b--two.png',
      'manifest.json',
    ]);
    expect(lines).toContain('1/3 a--one render=0ms total=675ms');
    expect(lines.some((line) => line.startsWith('3/3 c--three ERROR No QueryClient'))).toBe(true);
    expect(lines).toContain('never held still (1): b--two');
    expect(driver.calls.at(-1)).toEqual({ method: 'restore' });
    expect(channel.closed).toBe(true);
  });

  it('uses --bundle-id, --filter and --limit when given', async () => {
    driver.queueScreenshots(white);

    const manifest = await runCapture(
      options({ bundleId: 'co.given', filter: 'B', limit: 1 }),
      deps(),
    );

    expect(execCalls).toEqual([]);
    expect(channel.selected).toEqual(['b--two']);
    expect(manifest.summary.app?.bundleId).toBe('co.given');
  });
});

describe('runCapture with no story to capture', () => {
  it('warns that a capture without a story cannot be compared', async () => {
    const manifest = await runCapture(options({ filter: 'nope' }), deps());

    expect(manifest.stories).toEqual([]);
    expect(lines).toContain('left out by --filter or --limit: 3');
    expect(lines.at(-1)).toMatch(/^warning: --filter or --limit left out every story/);
  });
});

describe('runCapture with parameters.targus', () => {
  it('lists a skipped story without capturing it or counting it as failed', async () => {
    channel.setOutcome('a--one', { kind: 'rendered', parameters: { delay: null, skip: true } });
    channel.setOutcome('b--two', { kind: 'rendered', parameters: { delay: 1000, skip: false } });
    driver.queueScreenshots(white, white, white, black);

    const manifest = await runCapture(options(), deps());

    expect(manifest.summary).toMatchObject({
      storyCount: 2,
      captured: 2,
      failed: 0,
      skipped: [{ storyId: 'a--one', reason: 'parameter' }],
    });
    expect(manifest.stories.map((story) => story.id)).toEqual(['b--two', 'c--three']);
    expect(lines).toContain('1/3 a--one SKIPPED (by its parameters)');
    expect(lines).toContain('2/3 b--two render=0ms total=1375ms');
    expect(lines).toContain('skipped (1): a--one');
  });
});

describe('runCapture failures', () => {
  it('says so when --app is not an app, before it touches the simulator', async () => {
    const run = runCapture(options({ app: path.join(dir, 'nope.app') }), deps());

    await expect(run).rejects.toThrow('nope.app does not exist: pass the .app directory');
    expect(driver.calls).toEqual([]);
  });

  it('closes the channel when the device fails', async () => {
    driver.boot = () => Promise.reject(new Error('boot failed'));

    await expect(runCapture(options(), deps())).rejects.toThrow('boot failed');
    expect(driver.calls).toEqual([{ method: 'restore' }]);
    expect(channel.closed).toBe(true);
  });
});

describe('runCapture when the app crashes', () => {
  it('stops at once when the app exits at launch, and writes nothing', async () => {
    // Like the real channel when nothing connects: the index never arrives.
    channel.getIndex = () => new Promise(() => undefined);
    const launch = driver.launch.bind(driver);
    driver.launch = async (bundleId, env) => {
      await launch(bundleId, env);
      driver.exitApp();
    };

    await expect(runCapture(options(), deps())).rejects.toThrow(
      'the app co.example.app exited before any story was captured, probably a crash',
    );
    await expect(readdir(path.join(dir, 'out'))).rejects.toThrow('ENOENT');
    expect(channel.closed).toBe(true);
  });

  it('goes on after a story that ends the app, and writes the others', async () => {
    channel.setOutcome('b--two', { kind: 'disconnect' });
    driver.queueScreenshots(white);

    const manifest = await runCapture(options(), deps());

    expect(manifest.summary).toMatchObject({ captured: 2, failed: 1 });
    expect(lines.filter((line) => line.startsWith('2/3 '))).toEqual([
      '2/3 b--two ERROR the app co.example.app closed its Storybook channel connection while it ' +
        'showed b--two',
    ]);
  });

  it('polls once a second unless told otherwise', async () => {
    const { appPollMs, ...unset } = deps();
    expect(appPollMs).toBe(5);
    driver.queueScreenshots(white);

    const manifest = await runCapture(options({ limit: 1 }), unset);

    expect(manifest.summary.captured).toBe(1);
  });
});

describe('formatCaptureSummary', () => {
  it('prints "none" when nothing is unstable and skips timings with no captures', async () => {
    channel = createFakeStorybookChannel([]);
    const manifest = await runCapture(options(), deps());

    expect(formatCaptureSummary(manifest)).toEqual([
      'captured 0/0 snapshots in 0.0s',
      'failed: 0',
      'never held still (0): none',
    ]);
  });
});

describe('what runCapture prints', () => {
  it('names the variant in progress and error lines, and counts snapshots', async () => {
    channel.setOutcome('a--one', {
      kind: 'rendered',
      parameters: { delay: null, skip: false, contentSizes: ['ax5'] },
    });
    const tooBig = { kind: 'error', message: 'too big' } as const;
    channel.queueShown('a--one', { kind: 'shown' }, { kind: 'shown' }, tooBig);
    driver.queueScreenshots(white);

    await runCapture(options({ limit: 1 }), deps());

    expect(lines).toContain('1/1 a--one render=0ms total=675ms');
    expect(lines).toContain('1/1 a--one@ax5 ERROR too big');
    expect(lines).toContain('error a--one@ax5: too big');
    expect(lines.some((line) => line.startsWith('captured 1/2 snapshots in '))).toBe(true);
  });

  it('lists the snapshots whose images are identical', async () => {
    driver.queueScreenshots(white, white, white, black, black, black, white);

    await runCapture(options(), deps());

    expect(lines).toContain('identical images (1): a--one = c--three');
  });

  it('warns when no story was seen inside withTargus, unless none was captured', async () => {
    driver.queueScreenshots(white);
    channel = createFakeStorybookChannel(index, { decorated: false });
    await runCapture(options(), deps());
    expect(lines.at(-1)).toMatch(/^warning: the app does not run the withTargus decorator/);

    lines = [];
    channel = createFakeStorybookChannel(index, { decorated: false });
    for (const { id } of index) channel.setOutcome(id, { kind: 'timeout' });
    await runCapture(options(), deps());
    expect(lines.join('\n')).not.toContain('warning');
  });
});

describe('captureDepsFor', () => {
  it('drives an emulator for Android, on a port of the system’s choice, and else a simulator', async () => {
    const android = captureDepsFor({ platform: 'android' });
    const port = await android.openPort({ port: 0, connectTimeoutMs: 1, warn: () => undefined });
    await port.close();

    expect(port.port).toBeGreaterThan(0);
    expect(android.platform?.settingChanges).toBe('relaunch');
    expect(android.createDriver('emulator-5554', android.exec, 7007).constructor.name).toBe(
      'AdbDriver',
    );
    expect(captureDepsFor(undefined)).toBe(defaultCaptureDeps);
  });
});

describe('defaultCaptureDeps', () => {
  it('wires the real driver, clock and sleep', async () => {
    const real = defaultCaptureDeps.createDriver('SIM', defaultCaptureDeps.exec, 7007);
    const before = defaultCaptureDeps.clock.now().getTime();
    await defaultCaptureDeps.sleep(1);

    expect(real.constructor.name).toBe('SimctlDriver');
    expect(defaultCaptureDeps.clock.now().getTime()).toBeGreaterThanOrEqual(before);
  });
});
