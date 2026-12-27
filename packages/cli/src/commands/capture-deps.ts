import { setTimeout as delay } from 'node:timers/promises';

import type { Appearance, Clock, ContentSize, DeviceDriver, StorybookChannel } from '@targus/core';

import { ChannelHub } from '../adapters/channel-hub.ts';
import { execFileBuffer, type Exec } from '../adapters/exec.adapter.ts';
import {
  describeSimulator,
  type ChosenSimulator,
  type SimulatorFacts,
} from '../adapters/simulators.adapter.ts';
import { SimctlDriver } from '../adapters/simctl.adapter.ts';
import { systemClock } from '../adapters/system-clock.adapter.ts';
import { WsStorybookChannel } from '../adapters/ws-channel.adapter.ts';
import type { SignalSource } from '../capture/interrupt.ts';
import type { ChooseStories } from '../only-changed/choose-stories.ts';

export interface CaptureCommandOptions {
  /** One the user looks after, or a type and an iOS version for targus's own (ADR 0069). */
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
  readonly createDriver: (udid: string, exec: Exec) => DeviceDriver;
  /** What a simulator the user looks after is; null when simctl does not say. */
  readonly describeSimulator: (udid: string, exec: Exec) => Promise<SimulatorFacts | null>;
  /** How often the app process is checked during a capture; `defaultAppPollMs` if unset. */
  readonly appPollMs?: number;
  /** Where Ctrl-C and a cancelled CI job are heard of; this process if unset. */
  readonly signals?: SignalSource;
}

async function openPort(options: ChannelPortOptions): Promise<ChannelPort> {
  const { connectTimeoutMs, warn } = options;
  const hub = await ChannelHub.listen(options);
  return {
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
  openPort,
  createDriver: (udid, exec) => new SimctlDriver({ udid, exec }),
  // Mostly a label: a list that cannot be read must not stop the capture.
  describeSimulator: (udid, exec) => describeSimulator(udid, exec).catch(() => null),
};
