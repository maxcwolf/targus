import { setTimeout as delay } from 'node:timers/promises';

import type { Appearance, Clock, ContentSize, StorybookChannel } from '@targus/core';

import { AdbDriver } from '../adapters/adb.adapter.ts';
import { Adb } from '../adapters/adb.ts';
import { describeAndroid } from '../adapters/android-device.adapter.ts';
import { ChannelHub, type ChannelHubOptions } from '../adapters/channel-hub.ts';
import { execFileBuffer, type Exec } from '../adapters/exec.adapter.ts';
import {
  describeSimulator,
  type ChosenSimulator,
  type DeviceFacts,
} from '../adapters/simulators.adapter.ts';
import { SimctlDriver } from '../adapters/simctl.adapter.ts';
import { systemClock } from '../adapters/system-clock.adapter.ts';
import { WsStorybookChannel } from '../adapters/ws-channel.adapter.ts';
import { androidGuide } from '../capture/apk.ts';
import type { NativeDriver } from '../capture/app-watch.ts';
import type { SignalSource } from '../capture/interrupt.ts';
import type { ChooseStories } from '../only-changed/choose-stories.ts';
import { androidPlatform, type NativePlatform } from './native-platform.ts';

export interface CaptureCommandOptions {
  /** iOS when it is left out. */
  readonly platform?: NativePlatform['name'];
  /**
   * One the user looks after, or a type and an iOS version for targus's own (ADR 0069). For Android
   * the `udid` is the serial `adb` has for the emulator.
   */
  readonly simulator: { readonly udid: string } | ChosenSimulator;
  readonly app: string;
  readonly out: string;
  /** Light or dark mode, pinned on the simulator before the app launches (ADR 0035). */
  readonly appearance: Appearance;
  /** What a story is also captured in unless it says so itself (ADR 0062). */
  readonly appearances?: readonly Appearance[];
  readonly contentSizes?: readonly ContentSize[];
  readonly bundleId?: string;
  /** What keeps the build apart from the platform's others, for the manifest. */
  readonly target?: string;
  /** What the log says before the capture. */
  readonly notes?: readonly string[];
  readonly port: number;
  /** Address the channel listens on; only this machine can connect when it is left out. */
  readonly host?: string;
  /** How many simulators may run at once; 1 when it is left out. */
  readonly simulators?: number;
  readonly settle: number;
  readonly stabilityGap: number;
  readonly renderTimeout: number;
  readonly attempts: number;
  readonly connectTimeout: number;
  readonly filter?: string;
  readonly limit?: number;
  /** Leaves out the stories a change cannot have affected (`targus run --only-changed`). */
  readonly choose?: ChooseStories;
}

/** The port the apps of a run connect to. */
export interface ChannelPort {
  /** The port itself, also when the system was to pick one. */
  readonly port: number;
  /** The channel of the app on one simulator. */
  channelOf(udid: string): StorybookChannel;
  /** Stop listening, once the channels are closed. */
  close(): Promise<void>;
}

/** Where the channel listens, and how long it waits for an app. */
export interface ChannelPortOptions {
  readonly port: number;
  readonly host?: string | undefined;
  readonly connectTimeoutMs: number;
  readonly warn: (line: string) => void;
}

export interface CaptureCommandDeps {
  readonly exec: Exec;
  readonly clock: Clock;
  readonly sleep: (ms: number) => Promise<void>;
  readonly log: (line: string) => void;
  readonly openPort: (options: ChannelPortOptions) => Promise<ChannelPort>;
  readonly createDriver: (udid: string, exec: Exec, channelPort: number) => NativeDriver;
  /** What a simulator the user looks after is; null when simctl does not say. */
  readonly describeSimulator: (udid: string, exec: Exec) => Promise<DeviceFacts | null>;
  /** What is particular to the platform; iOS when it is left out. */
  readonly platform?: NativePlatform;
  /** How often the app process is checked during a capture; `defaultAppPollMs` if unset. */
  readonly appPollMs?: number;
  /** Where Ctrl-C and a cancelled CI job are heard of; this process if unset. */
  readonly signals?: SignalSource;
}

async function openPort(
  options: ChannelPortOptions,
  through: Pick<ChannelHubOptions, 'throughAdb' | 'hint'> = {},
): Promise<ChannelPort> {
  const { connectTimeoutMs, warn } = options;
  const hub = await ChannelHub.listen({ ...options, ...through });
  return {
    port: hub.port,
    channelOf: (udid) => WsStorybookChannel.on(hub.connectionsOf(udid), { connectTimeoutMs, warn }),
    close: () => hub.close(),
  };
}

export const defaultCaptureDeps: CaptureCommandDeps = {
  exec: execFileBuffer,
  clock: systemClock,
  sleep: (ms) => delay(ms),
  log: (line) => {
    process.stdout.write(`${line}\n`);
  },
  openPort: (options) => openPort(options),
  createDriver: (udid, exec) => new SimctlDriver({ udid, exec }),
  // Mostly a label: a list that cannot be read must not stop the capture.
  describeSimulator: (udid, exec) => describeSimulator(udid, exec).catch(() => null),
};

const androidHint =
  'on Android also check that the capture build allows unencrypted traffic to localhost, and is ' +
  `not a debug build: ${androidGuide}#the-app-never-connects`;

/** The emulators of this machine, whose apps connect through `adb` or the emulator itself. */
export const androidCaptureDeps: CaptureCommandDeps = {
  ...defaultCaptureDeps,
  platform: androidPlatform,
  openPort: (options) => openPort(options, { throughAdb: true, hint: androidHint }),
  createDriver: (serial, exec, channelPort) =>
    new AdbDriver({
      adb: new Adb(serial, exec),
      channelPort,
      sleep: defaultCaptureDeps.sleep,
      warn: defaultCaptureDeps.log,
    }),
  describeSimulator: (serial, exec) => describeAndroid(new Adb(serial, exec)),
};

/** What captures the devices of `options`, which are all of one platform. */
export const captureDepsFor = (
  options: Pick<CaptureCommandOptions, 'platform'> | undefined,
): CaptureCommandDeps =>
  options?.platform === 'android' ? androidCaptureDeps : defaultCaptureDeps;
