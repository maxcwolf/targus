import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readCaptureManifest } from '../capture/manifest.ts';
import { deviceOptions, FakeSimulatorMac, storyIndex } from './capture-devices.fake.ts';
import { captureDevices, type DeviceRequest } from './capture-devices.ts';

const phone = 'targus iPhone 16 (iOS 26.0)';
const pad = 'targus iPad mini (A17 Pro) (iOS 26.0)';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-devices-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** The phone and the iPad, and what came of each once the capture is over. */
function phoneAndPad(mac: FakeSimulatorMac, simulators = 1) {
  const ended: Record<string, string> = {};
  const request = (label: string, device: string): DeviceRequest => ({
    options: deviceOptions(device, path.join(dir, label), simulators),
    label,
    ended: (error) => {
      mac.events.push(`ended ${label}`);
      ended[label] = error?.message ?? 'captured';
      return Promise.resolve();
    },
  });
  return {
    ended,
    requests: [request('phone', 'iPhone 16'), request('ipad', 'iPad mini (A17 Pro)')],
  };
}

const captured = async (label: string) => {
  const { stories, summary } = await readCaptureManifest(path.join(dir, label));
  return { ids: stories.map(({ id }) => id), device: summary.device };
};

describe('captureDevices in turn', () => {
  it('starts, captures and stops one device before the next', async () => {
    const mac = new FakeSimulatorMac(storyIndex(3));
    const { ended, requests } = phoneAndPad(mac);

    await captureDevices(requests, mac.deps());

    expect(ended).toEqual({ phone: 'captured', ipad: 'captured' });
    expect(mac.events).toEqual([
      ...[`boot ${phone}`, `shutdown ${phone}`, 'ended phone'],
      ...[`boot ${pad}`, `shutdown ${pad}`, 'ended ipad'],
    ]);
    expect(await captured('ipad')).toEqual({
      ids: storyIndex(3).map(({ id }) => id),
      device: expect.objectContaining({
        name: 'iPad mini (A17 Pro)',
        runtime: 'iOS 26.0',
      }) as object,
    });
    expect(mac.portIsOpen).toBe(false);
    expect(mac.lines).toContain('[ipad] 3/3 c0--s2 render=0ms total=0ms');
    expect(mac.lines).not.toContain('waiting for new simulators to finish setting up');
  });

  it('pins a day on the iPad, whose status bar shows it', async () => {
    const mac = new FakeSimulatorMac(storyIndex(1));
    await captureDevices(phoneAndPad(mac).requests, mac.deps());

    const time = (name: string) =>
      mac
        .at(name)
        .driver.calls.flatMap((call) =>
          call.method === 'setStatusBar' ? [call.overrides.time] : [],
        );
    expect(time(phone)).toEqual(['9:41']);
    expect(time(pad)).toEqual([expect.stringMatching(/^2007-01-09T09:41:00/)]);
  });
});

describe('captureDevices when something is wrong', () => {
  it('goes on with the next device when one fails, and leaves on what was on', async () => {
    const mac = new FakeSimulatorMac(storyIndex(2), { [phone]: 'Booted', [pad]: 'Shutdown' });
    mac.at(phone).driver.install = () => Promise.reject(new Error('no space left'));
    const { ended, requests } = phoneAndPad(mac);

    await captureDevices(requests, mac.deps());

    expect(ended).toEqual({ phone: 'no space left', ipad: 'captured' });
    expect(mac.events).not.toContain(`shutdown ${phone}`);
    expect(mac.at(phone).driver.calls.at(-1)).toEqual({ method: 'restore' });
    expect(mac.at(phone).channel.closed).toBe(true);
  });

  it('touches no simulator when the port is taken', async () => {
    const mac = new FakeSimulatorMac(storyIndex(1));
    const { ended, requests } = phoneAndPad(mac);
    const openPort = () => Promise.reject(new Error('port 7007 is already in use'));

    const capturing = captureDevices(requests, { ...mac.deps(), openPort });

    await expect(capturing).rejects.toThrow('already in use');
    expect([ended, mac.events]).toEqual([{}, []]);
    await captureDevices([], { ...mac.deps(), openPort });
  });
});

describe('captureDevices at once', () => {
  it('starts every device before it captures any, once the new simulators have settled', async () => {
    const mac = new FakeSimulatorMac(storyIndex(2));
    let slow = 2;
    mac.onCreate = (_name, { driver }) => {
      const { ...before } = driver;
      driver.screenshot = () => {
        // Busy with setting itself up: two screenshots take three seconds each.
        if (slow > 0) mac.clock.advance(3000);
        slow -= 1;
        return before.screenshot();
      };
    };
    const { ended, requests } = phoneAndPad(mac, 2);

    await captureDevices(requests, mac.deps());

    expect(ended).toEqual({ phone: 'captured', ipad: 'captured' });
    expect(mac.events.slice(0, 2)).toEqual([`boot ${phone}`, `boot ${pad}`]);
    const waited = mac.lines.indexOf('waiting for new simulators to finish setting up');
    expect(waited).toBeGreaterThan(0);
    expect(mac.lines.findIndex((line) => line.includes('1/2'))).toBeGreaterThan(waited);
    expect(mac.lines.join('\n')).not.toContain('warning');
  });
});

describe('captureDevices and new simulators that are not ready', () => {
  it.each([
    ['once', 1],
    ['always', Infinity],
  ])('captures them all when a new one fails to answer %s', async (_often, failures) => {
    const mac = new FakeSimulatorMac(storyIndex(1));
    let left = failures;
    mac.onCreate = (name, { driver }) => {
      const { ...before } = driver;
      if (name !== pad) return;
      driver.screenshot = () => {
        // The time limit of simctl. By the time of the stories it answers.
        const isCapturing = mac.lines.some((line) => line.includes('warning: new simulators'));
        if (left <= 0 || isCapturing) return before.screenshot();
        left -= 1;
        mac.clock.advance(30_000);
        return Promise.reject(new Error('xcrun simctl io did not finish within 30 s'));
      };
    };
    const { ended, requests } = phoneAndPad(mac, 2);

    await captureDevices(requests, mac.deps());

    expect(ended).toEqual({ phone: 'captured', ipad: 'captured' });
  });

  it('does not wait for ever', async () => {
    const mac = new FakeSimulatorMac(storyIndex(1));
    mac.onCreate = (_name, { driver }) => {
      const { ...before } = driver;
      driver.screenshot = () => {
        mac.clock.advance(20_000);
        return before.screenshot();
      };
    };
    const { ended, requests } = phoneAndPad(mac, 2);

    await captureDevices(requests, mac.deps());

    expect(ended).toEqual({ phone: 'captured', ipad: 'captured' });
    expect(mac.lines).toContain(
      'warning: new simulators are still slow: captures can be slow or unstable this time',
    );
  });
});

describe('captureDevices at once when one does not start', () => {
  it('gives a device that does not start back at once, and captures the other', async () => {
    const mac = new FakeSimulatorMac(storyIndex(1), { [phone]: 'Shutdown', [pad]: 'Shutdown' });
    mac.at(phone).channel.getIndex = () => Promise.reject(new Error('the app did not connect'));
    const { ended, requests } = phoneAndPad(mac, 2);

    await captureDevices(requests, mac.deps());

    expect(ended).toEqual({ phone: 'the app did not connect', ipad: 'captured' });
    expect(mac.events.slice(0, 3)).toEqual([`boot ${phone}`, `shutdown ${phone}`, `boot ${pad}`]);
  });
});

describe('captureDevices when it is stopped', () => {
  it('shuts down every simulator it started, and tells of no device', async () => {
    const mac = new FakeSimulatorMac(storyIndex(4), { [phone]: 'Shutdown', [pad]: 'Shutdown' });
    const signals = new EventEmitter();
    mac.at(pad).channel.selectStory = () => {
      signals.emit('SIGINT', 'SIGINT');
      return new Promise(() => undefined);
    };
    mac.at(phone).channel.selectStory = () => new Promise(() => undefined);
    const { ended, requests } = phoneAndPad(mac, 2);

    await expect(captureDevices(requests, mac.deps(signals))).rejects.toThrow('stopped by SIGINT');

    expect(ended).toEqual({});
    expect(mac.events.slice(2).sort()).toEqual([`shutdown ${pad}`, `shutdown ${phone}`]);
    expect(mac.portIsOpen).toBe(false);
  });

  it('does not put back what it shuts down: there may be no time for both', async () => {
    const mac = new FakeSimulatorMac(storyIndex(1), { [phone]: 'Shutdown', [pad]: 'Shutdown' });
    const signals = new EventEmitter();
    mac.at(phone).driver.restore = () => new Promise(() => undefined);
    mac.at(phone).channel.selectStory = () => {
      signals.emit('SIGTERM', 'SIGTERM');
      return new Promise(() => undefined);
    };

    const capturing = captureDevices(phoneAndPad(mac).requests, mac.deps(signals));

    await expect(capturing).rejects.toThrow('stopped by SIGTERM');
    expect(mac.events).toEqual([`boot ${phone}`, `shutdown ${phone}`]);
  });

  it('starts no further device', async () => {
    const mac = new FakeSimulatorMac(storyIndex(1), { [phone]: 'Shutdown', [pad]: 'Shutdown' });
    const signals = new EventEmitter();
    mac.at(phone).driver.install = () => {
      signals.emit('SIGTERM', 'SIGTERM');
      return new Promise(() => undefined);
    };

    const capturing = captureDevices(phoneAndPad(mac).requests, mac.deps(signals));

    await expect(capturing).rejects.toThrow('stopped by SIGTERM');
    expect(mac.events).toEqual([`boot ${phone}`, `shutdown ${phone}`]);
  });
});
