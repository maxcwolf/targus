import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  createFakeClock,
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  type FakeStorybookChannel,
  type Surface,
} from '@targus/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { writeFakeApp } from '../capture/app-bundle.fake.ts';
import { emptyResult } from '../capture/capture-result.ts';
import { encodeSolidPng } from '../capture/solid-png.fake.ts';
import { SurfaceError } from '../capture/surface-error.ts';
import { portOf } from './capture.fake.ts';
import { progressLine } from './capture-output.ts';
import { runCapture } from './capture.ts';

const fits: Surface = {
  window: { width: 2, height: 2 },
  container: { y: 0, width: 2, height: 2 },
  lists: [],
  below: 0,
  above: 0,
  modal: null,
};
// Three components, which one simulator is given one after the other.
const index = [
  { id: 'a--one', title: 'A', name: 'One' },
  { id: 'b--two', title: 'B', name: 'Two' },
  { id: 'c--three', title: 'C', name: 'Three' },
];

let dir: string;
let channel: FakeStorybookChannel;
let lines: string[];

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-clipped-'));
  await writeFakeApp(path.join(dir, 'Example.app'));
  channel = createFakeStorybookChannel(index);
  lines = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function capture() {
  const clock = createFakeClock();
  const driver = createFakeDeviceDriver();
  driver.queueScreenshots(encodeSolidPng(2, 2, [255, 255, 255, 255]));
  return runCapture(
    {
      simulator: { udid: 'SIM' },
      app: path.join(dir, 'Example.app'),
      out: path.join(dir, 'out'),
      appearance: 'light',
      port: 7007,
      settle: 300,
      stabilityGap: 150,
      renderTimeout: 10_000,
      attempts: 2,
      connectTimeout: 60_000,
    },
    {
      exec: () => Promise.resolve({ stdout: Buffer.from('co.example.app\n'), stderr: '' }),
      clock,
      sleep: () => Promise.resolve(),
      log: (line) => lines.push(line),
      openPort: () => Promise.resolve(portOf(channel)),
      createDriver: () => driver,
      describeSimulator: () => Promise.resolve(null),
      appPollMs: 5,
    },
  );
}

const about = (text: string): string[] => lines.filter((line) => line.includes(text));

describe('what runCapture says about content below the fold', () => {
  it('says what is cut, in the summary and in the manifest', async () => {
    channel.setSurface('a--one', () => ({
      ...fits,
      lists: [{ content: 42, shown: 2, modal: true }],
      modal: 0,
    }));
    const { stories } = await capture();

    expect(lines).toContain('  a--one: 40 pt more, cut off by a native Modal');
    expect(stories.map(({ clipped }) => clipped)).toEqual([
      { reason: 'modal', hidden: 40 },
      null,
      null,
    ]);
  });

  it('says why the stories of an app cannot be measured when it comes up and at the end', async () => {
    const old = new SurfaceError('update @targus/react-native');
    for (const { id } of index) channel.setSurface(id, () => old);
    const { summary } = await capture();

    const why = 'content below the fold is not captured: update @targus/react-native';
    expect(about('below the fold')).toEqual([why, `warning: ${why}`]);
    expect(lines.indexOf(`warning: ${why}`)).toBeGreaterThan(lines.indexOf('failed: 0'));
    expect(summary.notMeasured).toBe('update @targus/react-native');
  });

  it('says with each story why that one cannot be measured', async () => {
    const silence = new SurfaceError('the app did not answer', 'silence');
    for (const id of ['a--one', 'c--three']) channel.setSurface(id, () => silence);
    const { stories } = await capture();

    const why = '\n  content below the fold is not captured: the app did not answer';
    expect(about('did not answer')).toEqual([
      expect.stringMatching(new RegExp(`^1/3 a--one .*${why}$`)),
      expect.stringMatching(new RegExp(`^3/3 c--three .*${why}$`)),
    ]);
    expect(stories.map(({ notMeasured }) => notMeasured)).toEqual([
      silence.message,
      undefined,
      silence.message,
    ]);
  });

  it('says how tall a story was', () => {
    const result = {
      ...emptyResult({ id: 'a--one', title: 'A', name: 'One' }),
      stable: true,
      tall: { points: 1200, shots: 3 },
    };

    expect(progressLine({ index: 0, total: 1, result, skipped: false })).toContain(
      ' 1200 pt tall (3 shots)',
    );
  });
});
