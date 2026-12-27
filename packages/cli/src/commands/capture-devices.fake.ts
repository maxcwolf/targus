import {
  createFakeClock,
  createFakeDeviceDriver,
  createFakeStorybookChannel,
  type FakeDeviceDriver,
  type FakeStorybookChannel,
  type StoryIndexEntry,
} from '@targus/core';

import { ExecError, type Exec } from '../adapters/exec.adapter.ts';
import type { Simulators } from '../adapters/simulators.adapter.ts';
import type { SignalSource } from '../capture/interrupt.ts';
import { encodeSolidPng } from '../capture/solid-png.fake.ts';
import { findDeviceType, planDevice } from '../run/device-plan.ts';
import { fakeSimulators } from '../run/this-mac.fake.ts';
import type { CaptureCommandDeps } from './capture-deps.ts';
import type { DeviceOptions } from './capture-device.ts';

/** Test-only: `count` stories, `each` to a component. */
export const storyIndex = (count: number, each = 5): StoryIndexEntry[] =>
  Array.from({ length: count }, (_, at) => {
    const title = `C${String(Math.floor(at / each))}`;
    return { id: `${title.toLowerCase()}--s${String(at)}`, title, name: `S${String(at)}` };
  });

/** Test-only: one simulator, with what the app on it answers. */
export interface FakeSimulator {
  readonly driver: FakeDeviceDriver;
  readonly channel: FakeStorybookChannel;
}

/** Test-only: a Mac whose simulators all have an app that shows `index`. */
export class FakeSimulatorMac {
  readonly lines: string[] = [];
  /** By simulator name: how many were made, and what they were told. */
  readonly simulators = new Map<string, FakeSimulator>();
  /** Every start and end of a simulator, in order. */
  readonly events: string[] = [];
  readonly clock = createFakeClock();
  private readonly byUdid = new Map<string, FakeSimulator>();
  portIsOpen = false;
  /** Set up a simulator before the capture uses it. */
  onCreate: (name: string, simulator: FakeSimulator) => void = () => undefined;

  constructor(
    private readonly index: readonly StoryIndexEntry[],
    /** Names of the simulators that are there already, and whether they are on. */
    private readonly existing: Readonly<Record<string, 'Booted' | 'Shutdown'>> = {},
  ) {
    for (const name of Object.keys(existing)) this.add(name);
  }

  at(name: string): FakeSimulator {
    const simulator = this.simulators.get(name);
    if (simulator === undefined) throw new Error(`no simulator ${name}`);
    return simulator;
  }

  deps(signals?: SignalSource): CaptureCommandDeps {
    return {
      exec: this.exec,
      clock: this.clock,
      sleep: (ms) => {
        this.clock.advance(ms);
        return Promise.resolve();
      },
      log: (line) => this.lines.push(line),
      openPort: () => {
        this.portIsOpen = true;
        return Promise.resolve({
          port: 7007,
          channelOf: (udid) => this.known(udid).channel,
          close: () => {
            this.portIsOpen = false;
            return Promise.resolve();
          },
        });
      },
      createDriver: (udid) => this.known(udid).driver,
      describeSimulator: () => Promise.resolve(null),
      appPollMs: 5,
      ...(signals === undefined ? {} : { signals }),
    };
  }

  private known(udid: string): FakeSimulator {
    const simulator = this.byUdid.get(udid);
    if (simulator === undefined) throw new Error(`no simulator with the UDID ${udid}`);
    return simulator;
  }

  private add(name: string): string {
    const driver = createFakeDeviceDriver();
    driver.queueScreenshots(encodeSolidPng(2, 2, [255, 255, 255, 255]));
    const recorded = { ...driver };
    for (const method of ['boot', 'shutdown'] as const) {
      driver[method] = () => {
        this.events.push(`${method} ${name}`);
        return recorded[method]();
      };
    }
    const simulator = { driver, channel: createFakeStorybookChannel(this.index) };
    this.simulators.set(name, simulator);
    this.byUdid.set(`udid of ${name}`, simulator);
    return `udid of ${name}`;
  }

  private list(): Simulators {
    const [runtime] = fakeSimulators.runtimes;
    const devices = Object.entries(this.existing).map(([name, state]) => ({
      ...{ name, udid: `udid of ${name}`, isAvailable: true, state, deviceTypeIdentifier: '' },
    }));
    return { ...fakeSimulators, devices: { [runtime?.identifier ?? '']: devices } };
  }

  private readonly exec: Exec = (file, args) => {
    const answer = (text: string) => Promise.resolve({ stdout: Buffer.from(text), stderr: '' });
    if (file === 'plutil') return Promise.reject(new ExecError('no such key', ''));
    if (args[1] === 'list') return answer(JSON.stringify(this.list()));
    const name = args[2] ?? '';
    const udid = this.add(name);
    this.onCreate(name, this.known(udid));
    return answer(`${udid}\n`);
  };
}

/** Test-only: how to capture a device of that type on iOS 26.0 into `out`. */
export function deviceOptions(device: string, out: string, simulators = 1): DeviceOptions {
  const type = findDeviceType(fakeSimulators, device);
  const wishes = { configured: 'iOS 26.0', baseline: null, refusedFrom: null };
  return {
    simulator: planDevice(fakeSimulators, type, wishes),
    ...{ app: 'A.app', bundleId: 'co.example', out, appearance: 'light', port: 7007, simulators },
    ...{ settle: 0, stabilityGap: 0, renderTimeout: 1000, attempts: 1, connectTimeout: 1000 },
  };
}
