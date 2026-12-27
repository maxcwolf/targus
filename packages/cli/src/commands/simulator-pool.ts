import type { StorybookChannel } from '@targus/core';

import { ownSimulator } from '../adapters/simulators.adapter.ts';
import type { NativeDriver } from '../capture/app-watch.ts';
import type { CaptureCommandDeps, CaptureCommandOptions, ChannelPort } from './capture-deps.ts';

/** A simulator that a capture has taken, with the channel of the app on it. */
export interface Station {
  readonly udid: string;
  /** How the log names it. */
  readonly name: string;
  readonly driver: NativeDriver;
  readonly channel: StorybookChannel;
  /** It was just created, and will be busy for minutes after its first start. */
  readonly isNew: boolean;
  /** End the app's connection, and put the simulator back as it was: off, if we started it. */
  readonly close: () => Promise<void>;
}

const attempt = (step: Promise<unknown>): Promise<unknown> => step.catch(() => undefined);

/**
 * One that was on stays on: somebody left it on. One of ours that we started is only shut down: the
 * next run sets everything again, and a CI runner that cancelled the job may not leave the time to put
 * it back first. The user's own keeps its settings while it is off, so those are put back before.
 */
async function giveBack(
  driver: NativeDriver,
  { isBooted, isOurs }: { readonly isBooted: boolean; readonly isOurs: boolean },
): Promise<void> {
  if (isBooted || !isOurs) await attempt(driver.restore());
  if (!isBooted) await driver.shutdown();
}

/** The simulators a run has taken and not given back, so that whatever ends the run can. */
export class SimulatorPool {
  private readonly taken = new Set<Station>();

  constructor(
    private readonly port: ChannelPort,
    private readonly deps: CaptureCommandDeps,
    /** Aborted when no simulator is to be taken any more. */
    private readonly stop: AbortSignal,
  ) {}

  /**
   * The device's first simulator, or with `count` 2 its second; created if there is none yet. `isOff`
   * says that the one the user named is off.
   */
  async take(
    { simulator, port }: CaptureCommandOptions,
    { count, isOff }: { readonly count: number; readonly isOff: boolean },
    log: (line: string) => void,
  ): Promise<Station> {
    const { exec, createDriver } = this.deps;
    this.stop.throwIfAborted();
    const found =
      'udid' in simulator
        ? { udid: simulator.udid, name: simulator.udid, isBooted: !isOff, isNew: false }
        : await ownSimulator({ chosen: simulator, port, count }, exec, log);
    this.stop.throwIfAborted();
    const { udid, name, isBooted, isNew } = found;
    const driver = createDriver(udid, exec, this.port.port);
    const channel = this.port.channelOf(udid);
    let closed: Promise<void> | undefined;
    const station: Station = {
      ...{ udid, name, driver, channel, isNew },
      close: () => {
        closed ??= Promise.all([
          attempt(channel.close()),
          attempt(giveBack(driver, { isBooted, isOurs: !('udid' in simulator) })),
        ]).then(() => {
          this.taken.delete(station);
        });
        return closed;
      },
    };
    this.taken.add(station);
    return station;
  }

  /** Give everything back. */
  async close(): Promise<void> {
    await Promise.all([...this.taken].map((station) => station.close()));
    await this.port.close();
  }
}
