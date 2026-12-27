import { connect, createServer, type Server } from 'node:net';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';

import { isLocalOrigin } from './channel-server.ts';
import { WsStorybookChannel } from './ws-channel.adapter.ts';
import { connectApp, startApp } from './ws-channel.scripted-app.ts';

let channel: WsStorybookChannel | undefined;
let other: Server | undefined;
let warnings: string[] = [];

async function listen(port = 0, host?: string): Promise<WsStorybookChannel> {
  channel = await WsStorybookChannel.listen({
    port,
    host,
    connectTimeoutMs: 2000,
    reportGraceMs: 30,
    warn: (line) => warnings.push(line),
  });
  return channel;
}

/** Take a port on `host`, as another process would. */
async function occupy(host: string): Promise<number> {
  const server = createServer();
  other = server;
  await new Promise<void>((resolve) => {
    server.listen(0, host, resolve);
  });
  const address = server.address();
  return typeof address === 'object' && address !== null ? address.port : 0;
}

/** `open`, or `refused`, for a websocket handshake. */
function handshake(url: string, origin?: string, host?: string): Promise<string> {
  return new Promise((resolve) => {
    const socket = new WebSocket(url, {
      ...(origin === undefined ? {} : { origin }),
      ...(host === undefined ? {} : { headers: { host } }),
    });
    socket.once('open', () => {
      socket.terminate();
      resolve('open');
    });
    socket.once('error', () => {
      resolve('refused');
    });
  });
}

afterEach(async () => {
  await channel?.close();
  channel = undefined;
  await new Promise<void>((resolve) => {
    if (other === undefined) resolve();
    else
      other.close(() => {
        resolve();
      });
  });
  other = undefined;
  warnings = [];
});

describe('WsStorybookChannel listener', () => {
  it('accepts the app on either loopback address', async () => {
    const { port } = await listen();

    expect(await handshake(`ws://127.0.0.1:${port}`)).toBe('open');
    expect(await handshake(`ws://[::1]:${port}`)).toBe('open');
  });

  it('listens only on --host when it is given, for an app that names that address', async () => {
    const { port } = await listen(0, '0.0.0.0');
    const url = `ws://127.0.0.1:${port}`;

    expect(await handshake(`ws://[::1]:${port}`)).toBe('refused');
    expect(await handshake(url)).toBe('open');
    // What React Native sends to a Mac at 192.168.1.4: its own address, twice.
    expect(await handshake(url, 'http://192.168.1.4:7007', '192.168.1.4:7007')).toBe('open');
    expect(await handshake(url, 'https://example.com', '192.168.1.4:7007')).toBe('refused');
    expect(await handshake(url, 'null', '192.168.1.4:7007')).toBe('refused');
  });

  it.each(['127.0.0.1', '::1'])('fails when the port is taken on %s', async (host) => {
    const port = await occupy(host);

    await expect(listen(port)).rejects.toMatchObject({ code: 'EADDRINUSE' });
  });

  it('turns away a web page of another site', async () => {
    const { port } = await listen();

    expect(await handshake(`ws://127.0.0.1:${port}`, 'https://example.com')).toBe('refused');
    expect(await handshake(`ws://127.0.0.1:${port}`, `http://localhost:${port}`)).toBe('open');
  });
});

describe('isLocalOrigin', () => {
  it('takes no origin and the loopback names, and nothing else', () => {
    // The last is Storybook's own default on Android: how an emulator calls this machine.
    for (const origin of [
      ...[undefined, 'http://localhost', 'http://127.0.0.1:1', 'http://[::1]:2'],
      'http://10.0.2.2:7007',
    ]) {
      expect(isLocalOrigin(origin)).toBe(true);
    }
    for (const origin of [
      ...['https://localhost.example.com', 'null', 'http://192.168.0.2'],
      ...['http://10.0.2.3:7007', 'http://example.org'],
    ]) {
      expect(isLocalOrigin(origin)).toBe(false);
    }
  });
});

describe('WsStorybookChannel connections', () => {
  it('drops a client that sends a malformed frame, and lives on', async () => {
    const server = await listen();
    const raw = connect(server.port, '127.0.0.1');
    const closed = new Promise((resolve) => raw.once('close', resolve));
    raw.write(
      'GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n',
    );
    await new Promise((resolve) => raw.once('data', resolve));
    raw.write(Buffer.from([0x81, 0x01, 0x61]));

    await closed;
    await startApp(server);
    expect(server.decorated).toBe(true);
  });

  it('ignores a second app, with a warning, until the first one is gone', async () => {
    const server = await listen();
    const first = await startApp(server);
    const second = await connectApp(server.port);
    await vi.waitFor(() => {
      expect(warnings).toEqual([
        `warning: a second app connected to port ${server.port}; it is ignored while the first ` +
          'one is connected',
      ]);
    });
    const selection = server.selectStory('chat--mine', 1000);
    await first.nextMessage();
    second.send('targus/storyParameters', { storyId: 'chat--mine', targus: { skip: true } });
    second.send('storyRendered', 'second--story');
    await new Promise((resolve) => setTimeout(resolve, 30));
    first.send('targus/storyParameters', { storyId: 'chat--mine', targus: { delay: 5 } });
    expect(await selection).toMatchObject({ parameters: { delay: 5, skip: false } });

    first.socket.terminate();
    await vi.waitFor(() => {
      expect(server.shownStory('chat--mine')).toEqual({ kind: 'replaced', by: 'second--story' });
    });
    const next = server.selectStory('chat--mine', 1000);
    expect(await second.nextMessage()).toMatchObject({ type: 'setCurrentStory' });
    second.send('storyUnchanged', 'chat--mine');
    expect(await next).toMatchObject({ kind: 'rendered' });
  });
});
