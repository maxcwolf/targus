import { EventEmitter } from 'node:events';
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
import { runCapture, type CaptureCommandDeps, type CaptureCommandOptions } from './capture.ts';

const white = encodeSolidPng(2, 2, [255, 255, 255, 255]);
const index = [
  { id: 'a--one', title: 'A', name: 'One' },
  { id: 'b--two', title: 'B', name: 'Two' },
  { id: 'c--three', title: 'C', name: 'Three' },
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

describe('runCapture --appearance', () => {
  it('pins the --appearance before the app launches and records it', async () => {
    driver.queueScreenshots(white);

    const manifest = await runCapture(options({ appearance: 'dark', limit: 1 }), deps());

    const methods = driver.calls.map((call) => call.method);
    expect(driver.calls).toContainEqual({ method: 'setAppearance', appearance: 'dark' });
    expect(methods.indexOf('setAppearance')).toBeLessThan(methods.indexOf('launch'));
    expect(manifest.summary.device.appearance).toBe('dark');
    expect(lines[0]).toMatch(/ in dark mode$/);
  });
});

describe('runCapture with variants', () => {
  it('captures every story in the settings of the project', async () => {
    driver.queueScreenshots(white);

    const manifest = await runCapture(
      options({ appearances: ['light', 'dark'], contentSizes: ['ax5'], limit: 1 }),
      deps(),
    );

    const variants = manifest.stories.map((story) => story.variant);
    expect(variants).toEqual(['default', 'ax5', 'dark', 'dark-ax5']);
  });

  it('starts the app again for a story that opened a native dialog, and after it', async () => {
    driver.queueScreenshots(white);
    channel.setOpensDialog('a--one');

    await runCapture(options(), deps());

    expect(driver.calls.filter((call) => call.method === 'launch')).toHaveLength(3);
    expect(lines.filter((line) => line.startsWith('starting the app again'))).toHaveLength(2);
  });
});

describe('runCapture and the simulator it was given', () => {
  it('is put back and shut down again when it was off, and left on when it was not', async () => {
    driver.queueScreenshots(white);
    const facts = { name: 'mine', runtime: null, deviceType: null, pixelRatio: 3, isIpad: false };
    const endOf = async (isOff: boolean): Promise<string[]> => {
      const describeSimulator = () => Promise.resolve({ ...facts, isOff });
      await runCapture(options({ limit: 1 }), { ...deps(), describeSimulator });
      return driver.calls.slice(-2).map(({ method }) => method);
    };

    expect(await endOf(true)).toEqual(['restore', 'shutdown']);
    expect(await endOf(false)).toEqual(['screenshot', 'restore']);
  });

  it('is put back on Ctrl-C, in the middle of a story', async () => {
    const signals = new EventEmitter();
    channel.selectStory = () => {
      signals.emit('SIGINT', 'SIGINT');
      return new Promise(() => undefined);
    };

    const running = runCapture(options(), { ...deps(), signals });

    await expect(running).rejects.toThrow('stopped by SIGINT');
    expect(driver.calls.at(-1)).toEqual({ method: 'restore' });
    expect(channel.closed).toBe(true);
    expect(lines.at(-1)).toMatch(/^stopping: putting the simulator back/);
    await expect(readdir(path.join(dir, 'out'))).rejects.toThrow('ENOENT');
  });
});
