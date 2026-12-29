import type { IncomingMessage } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';

import type { WebSocket } from 'ws';

import { ChannelServer, type ChannelConnections } from './channel-server.ts';
import { connectionOwner, type Owner, type Peer } from './connection-owner.adapter.ts';

export interface ChannelHubOptions {
  readonly port: number;
  /** Address to listen on; without one, only this machine can connect. */
  readonly host?: string | undefined;
  readonly warn: (line: string) => void;
  /** Whose a connection is; asks macOS by default. */
  readonly ownerOf?: (peer: Peer, channelPort: number) => Promise<Owner>;
  readonly retryMs?: number;
  /**
   * The app is on an Android emulator: its connections come from `adb`, or from the emulator, which
   * are programs of this machine.
   */
  readonly throughAdb?: boolean;
  /** What else to look at when no app has come. */
  readonly hint?: string;
}

type Listener = (socket: WebSocket) => void;

/** How often the owner of a connection is looked for: macOS may list it a moment late. */
const lookups = 3;

/** How much of a command a warning quotes. */
const commandLength = 80;

const unknownOwner: Owner = { kind: 'unknown' };

/**
 * The one channel port of a run, shared by its simulators. Every app connects to the same port and
 * does not say where it runs, so each connection is held until macOS has said which simulator it
 * is from, and then handed to the channel of that one (ADR 0069).
 */
export class ChannelHub {
  private readonly listeners = new Map<string, Listener>();
  /** How many connections nobody could be found for. */
  private unknown = 0;
  /** What was turned away connects again every second or so, and is told of once. */
  private readonly ignored = new Set<string>();

  private constructor(
    private readonly server: ChannelServer,
    private readonly options: ChannelHubOptions,
  ) {
    server.onConnection((socket, request) => {
      void this.route(socket, request);
    });
  }

  static async listen(options: ChannelHubOptions): Promise<ChannelHub> {
    return new ChannelHub(await ChannelServer.listen(options.port, options.host), options);
  }

  get port(): number {
    return this.server.port;
  }

  /** The connections of the simulator `udid`, as a port of its own. Closing it closes no other. */
  connectionsOf(udid: string): ChannelConnections {
    const key = udid.toUpperCase();
    const { listeners, port } = this;
    const unmatched = (): string | null => this.unmatched();
    return {
      port,
      onConnection: (listener) => {
        if (listeners.has(key)) throw new Error(`simulator ${udid} is being captured already`);
        listeners.set(key, listener);
      },
      close: () => {
        listeners.delete(key);
        return Promise.resolve();
      },
      get unmatched() {
        return unmatched();
      },
    };
  }

  /** Stop listening. The channels end their own connections. */
  close(): Promise<void> {
    return this.server.close();
  }

  private unmatched(): string | null {
    return this.unknown === 0
      ? (this.options.hint ?? null)
      : `an app did connect (${this.unknown}), but macOS did not say which simulator it runs on, ` +
          'and this run uses several: check that `lsof` works, or pass --device to run one alone';
  }

  /**
   * The socket is paused meanwhile, so that what the app says at once, and that it left, reach the
   * channel in order.
   */
  private async route(socket: WebSocket, request: IncomingMessage): Promise<void> {
    socket.pause();
    const listener = this.listenerFor(await this.findOwner(request), socket);
    if (listener === undefined) socket.terminate();
    else listener(socket);
    socket.resume();
  }

  private async findOwner({ socket }: IncomingMessage): Promise<Owner> {
    const { ownerOf = connectionOwner, retryMs = 250 } = this.options;
    const { remoteAddress: address, remotePort: port } = socket;
    if (address === undefined || port === undefined) return unknownOwner;
    for (let lookup = 1; ; lookup += 1) {
      const owner = await ownerOf({ address, port }, this.port).catch(() => unknownOwner);
      if (owner.kind !== 'unknown' || lookup === lookups) return owner;
      await delay(retryMs);
    }
  }

  /** The channel a connection is for; undefined for one that is turned away. */
  private listenerFor(owner: Owner, socket: WebSocket): Listener | undefined {
    const { host, throughAdb = false } = this.options;
    if (owner.kind === 'simulator') {
      const listener = this.listeners.get(owner.udid);
      if (listener === undefined) this.ignore(`an app on another simulator (${owner.udid})`);
      return listener;
    }
    // With `--host` too the app may come through a program that passes connections on.
    const isPassedOn = throughAdb || host !== undefined;
    if (owner.kind === 'unknown' || isPassedOn) return this.onlyListener(socket);
    // Such as `adb`, for an Android app whose port it forwards.
    this.ignore(
      `a program on port ${this.port} that is not on a simulator: ` +
        owner.command.slice(0, commandLength),
    );
    return undefined;
  }

  private ignore(who: string): void {
    if (this.ignored.has(who)) return;
    this.ignored.add(who);
    this.options.warn(`ignored ${who}`);
  }

  /**
   * An app of nobody knows what, such as one that comes in through `--host`: with one simulator on
   * the port it can only be meant for that one, with several it would be a guess.
   */
  private onlyListener(socket: WebSocket): Listener | undefined {
    if (this.listeners.size === 1) return [...this.listeners.values()][0];
    // One that is gone already needs no channel.
    if (socket.readyState === socket.OPEN) this.unknown += 1;
    return undefined;
  }
}
