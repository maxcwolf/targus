import type { IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

import { WebSocketServer, type WebSocket } from 'ws';

/**
 * Both loopback addresses. The app connects to `localhost`, which may resolve to either, and a
 * simulator shares the Mac's loopback, so nothing outside this machine needs to reach the port.
 */
const loopbackHosts = ['127.0.0.1', '::1'] as const;
/** `10.0.2.2` is what an Android emulator calls this machine, and Storybook's default there. */
const loopbackNames = new Set<string>(['localhost', '127.0.0.1', '[::1]', '10.0.2.2']);

/** What `listen` fails with for `::1` on a machine without IPv6. */
const noIpv6 = new Set(['EADDRNOTAVAIL', 'EAFNOSUPPORT']);

/**
 * Whether a handshake may come from the app. Websockets have no same-origin rule, so any page
 * open in a browser on this machine could connect; a browser always names its page's origin.
 * React Native names the channel's own address, or nothing.
 */
export function isLocalOrigin(origin: string | undefined): boolean {
  if (origin === undefined) return true;
  try {
    return loopbackNames.has(new URL(origin).hostname);
  } catch {
    return false;
  }
}

/** Whether `origin` names the address the client connected to, as React Native's does. */
function isOwnOrigin(origin: string | undefined, host: string | undefined): boolean {
  return origin === undefined || (URL.canParse(origin) && new URL(origin).host === host);
}

function portOf(server: WebSocketServer): number {
  return (server.address() as AddressInfo).port;
}

function listenOn(host: string, port: number, localOnly: boolean): Promise<WebSocketServer> {
  return new Promise((resolve, reject) => {
    const server = new WebSocketServer({
      host,
      port,
      verifyClient: ({ origin, req }: { origin: string | undefined; req: IncomingMessage }) =>
        isLocalOrigin(origin) || (!localOnly && isOwnOrigin(origin, req.headers.host)),
    });
    server.once('error', reject);
    server.once('listening', () => {
      server.off('error', reject);
      resolve(server);
    });
  });
}

function closeServer(server: WebSocketServer): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

/** `::1` on the port `127.0.0.1` got, or nothing on a machine without IPv6. */
async function listenOnIpv6(first: WebSocketServer): Promise<WebSocketServer[]> {
  try {
    return [await listenOn(loopbackHosts[1], portOf(first), true)];
  } catch (error) {
    if (error instanceof Error && 'code' in error && noIpv6.has(String(error.code))) return [];
    await closeServer(first);
    throw error;
  }
}

/** Where the connections of a `WsStorybookChannel` come from. */
export interface ChannelConnections {
  readonly port: number;
  onConnection(listener: (socket: WebSocket) => void): void;
  close(): Promise<void>;
  /** What was seen instead of the app, for the error of a channel that nothing connected to. */
  readonly unmatched?: string | null;
}

/** The websocket listeners behind one channel port. */
export class ChannelServer implements ChannelConnections {
  private constructor(private readonly servers: readonly [WebSocketServer, ...WebSocketServer[]]) {}

  /**
   * Listen on `host`, or on both loopback addresses when there is none. A port taken on either
   * one is an error: the app could connect to whatever else holds it.
   */
  static async listen(port: number, host?: string): Promise<ChannelServer> {
    if (host !== undefined) return new ChannelServer([await listenOn(host, port, false)]);
    const first = await listenOn(loopbackHosts[0], port, true);
    return new ChannelServer([first, ...(await listenOnIpv6(first))]);
  }

  get port(): number {
    return portOf(this.servers[0]);
  }

  onConnection(listener: (socket: WebSocket, request: IncomingMessage) => void): void {
    for (const server of this.servers) server.on('connection', listener);
  }

  /** Stop listening. The caller ends the open connections, which this waits for. */
  async close(): Promise<void> {
    await Promise.all(this.servers.map(closeServer));
  }
}
