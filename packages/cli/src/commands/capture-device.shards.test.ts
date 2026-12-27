import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createFakeStorybookChannel } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readCaptureManifest } from '../capture/manifest.ts';
import { deviceOptions, FakeSimulatorMac, storyIndex } from './capture-devices.fake.ts';
import type { DeviceOptions } from './capture-device.ts';
import { captureDevices } from './capture-devices.ts';

// The stories of one device, shared by several simulators.

const first = 'targus iPhone 16 (iOS 26.0)';
const names = [first, `${first} #2`, `${first} #3`];
const used = Object.fromEntries(names.map((name) => [name, 'Shutdown'] as const));

let out: string;

beforeEach(async () => {
  out = await mkdtemp(path.join(tmpdir(), 'targus-shards-'));
});

afterEach(async () => {
  await rm(out, { recursive: true, force: true });
});

async function capture(
  mac: FakeSimulatorMac,
  simulators: number,
  selection: Pick<DeviceOptions, 'limit' | 'choose'> = {},
) {
  const errors: (string | null)[] = [];
  const options = { ...deviceOptions('iPhone 16', out, simulators), ...selection };
  await captureDevices(
    [
      {
        options,
        ended: (error) => {
          errors.push(error?.message ?? null);
          return Promise.resolve();
        },
      },
    ],
    mac.deps(),
  );
  return errors[0];
}

const selectedBy = (mac: FakeSimulatorMac) => names.map((name) => mac.at(name).channel.selected);

describe('a device on several simulators', () => {
  it('shares its stories by component, and writes them in the order of the index', async () => {
    const mac = new FakeSimulatorMac(storyIndex(100), used);

    expect(await capture(mac, 3)).toBeNull();

    const manifest = await readCaptureManifest(out);
    expect(manifest.stories.map(({ id }) => id)).toEqual(storyIndex(100).map(({ id }) => id));
    const components = selectedBy(mac).map(
      (ids) => new Set(ids.map((id) => id.split('--')[0] ?? '')),
    );
    expect(components.every(({ size }) => size > 0)).toBe(true);
    expect(components.reduce((sum, { size }) => sum + size, 0)).toBe(20);
    expect(manifest.summary).toMatchObject({ captured: 100, device: { udid: `udid of ${first}` } });
    expect(mac.lines.filter((line) => line.includes(' render='))).toHaveLength(100);
    expect(mac.lines.some((line) => line.startsWith('100/100 '))).toBe(true);
    expect(mac.lines).toContain('sharing 100 stories over 3 simulators');
    // Warming up apart, each simulator is started before any story is captured.
    expect(mac.events.slice(0, 3)).toEqual(names.map((name) => `boot ${name}`));
  });

  it('starts no more simulators than its stories are worth', async () => {
    const mac = new FakeSimulatorMac(storyIndex(100), used);

    expect(await capture(mac, 3, { limit: 40 })).toBeNull();

    expect(mac.events).toEqual([`boot ${first}`, `shutdown ${first}`]);
    const { summary } = await readCaptureManifest(out);
    expect([summary.captured, summary.skipped.length]).toEqual([40, 60]);
    expect(mac.lines).toContain('40 stories: one simulator is enough (one for every 40)');
  });
});

describe('a device of a run with --only-changed', () => {
  const unaffected = (count: number) =>
    storyIndex(count).map(({ id }) => ({ storyId: id, reason: 'unaffected' as const }));

  it('gets no simulator, not even a new one, when it has nothing to capture', async () => {
    const mac = new FakeSimulatorMac(storyIndex(100));
    const allLeftOut = unaffected(100);
    const choice = { baselineBuildId: 'build-41', allLeftOut, leaveOut: () => allLeftOut };

    expect(await capture(mac, 3, { choose: () => Promise.resolve(choice) })).toBeNull();

    expect(mac.simulators.size).toBe(0);
    expect((await readCaptureManifest(out)).summary).toMatchObject({
      ...{ captured: 0, baselineBuildId: 'build-41' },
      device: { udid: null, name: 'iPhone 16', runtime: 'iOS 26.0' },
    });
  });

  it('starts only the simulators that the stories left to capture are worth', async () => {
    const mac = new FakeSimulatorMac(storyIndex(100), used);
    const leaveOut = () => unaffected(70);
    const choice = { baselineBuildId: 'build-41', allLeftOut: null, leaveOut };

    expect(await capture(mac, 3, { choose: () => Promise.resolve(choice) })).toBeNull();

    expect(mac.events).toEqual([`boot ${first}`, `shutdown ${first}`]);
    expect((await readCaptureManifest(out)).summary.captured).toBe(30);
  });
});

describe('an extra simulator', () => {
  it.each([
    [
      'does not start',
      (mac: FakeSimulatorMac) => {
        mac.at(names[1] ?? '').driver.boot = () => Promise.reject(new Error('boot failed'));
      },
      'warning: simulator #2 is not used: boot failed',
    ],
    [
      'has other stories',
      (mac: FakeSimulatorMac) => {
        const other = createFakeStorybookChannel(storyIndex(79));
        mac.at(names[1] ?? '').channel.getIndex = () => other.getIndex();
      },
      'warning: simulator #2 has other stories, so it is not used',
    ],
  ])('that %s leaves its share to the others', async (_what, breakIt, warning) => {
    const mac = new FakeSimulatorMac(storyIndex(80), used);
    breakIt(mac);

    expect(await capture(mac, 2)).toBeNull();

    expect(mac.lines).toContain(warning);
    expect(selectedBy(mac).map((ids) => ids.length)).toEqual([80, 0, 0]);
    expect(mac.at(names[1] ?? '').driver.calls.at(-1)).toEqual({ method: 'shutdown' });
  });

  it('that loses its app while others start is given back, and its share is captured', async () => {
    const mac = new FakeSimulatorMac(storyIndex(120), used);
    mac.at(names[2] ?? '').driver.install = () => {
      mac.at(names[1] ?? '').driver.exitApp();
      mac.at(names[1] ?? '').channel.disconnect();
      return Promise.resolve();
    };

    expect(await capture(mac, 3)).toBeNull();

    expect(mac.lines).toContain(`warning: simulator ${first} #2 is not used: its app has gone`);
    const shared = selectedBy(mac).map((ids) => ids.length);
    expect(shared[1]).toBe(0);
    expect((shared[0] ?? 0) + (shared[2] ?? 0)).toBe(120);
  });
});

describe('a story that ends the app on one of several simulators', () => {
  it('fails alone', async () => {
    const mac = new FakeSimulatorMac(storyIndex(80), used);
    const ending = 'c15--s79';
    for (const name of names.slice(0, 2)) {
      mac.at(name).channel.setOutcome(ending, { kind: 'disconnect' });
    }

    expect(await capture(mac, 2)).toBeNull();

    const { summary, stories } = await readCaptureManifest(out);
    expect([summary.captured, summary.failed]).toEqual([79, 1]);
    expect(stories.find(({ error }) => error !== null)?.id).toBe(ending);
  });

  it('ends the capture for all when the app does not start again', async () => {
    const mac = new FakeSimulatorMac(storyIndex(80), used);
    const { channel, driver } = mac.at(names[1] ?? '');
    channel.selectStory = () => {
      driver.launch = () => Promise.reject(new Error('the simulator is off'));
      driver.exitApp();
      channel.disconnect();
      return Promise.reject(new Error('the app has gone'));
    };

    expect(await capture(mac, 2)).toBe('the simulator is off');

    expect(mac.at(first).channel.selected.length).toBeLessThan(80);
    expect(mac.events.slice(2).sort()).toEqual([`shutdown ${first}`, `shutdown ${first} #2`]);
  });
});
