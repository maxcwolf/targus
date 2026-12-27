import type { Socket } from 'node:net';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ChannelHub, type ChannelHubOptions } from './channel-hub.ts';
import type { Owner, Peer } from './connection-owner.adapter.ts';
import { WsStorybookChannel } from './ws-channel.adapter.ts';
import { connectApp, index, showStory, type ScriptedApp } from './ws-channel.scripted-app.ts';

// Several simulators on one port, over real sockets; only who owns a connection is scripted.

const phone = '1F0E4E9C-5A3B-4F0C-9D43-6C4A5C0E1B2D';
const pad = 'A2B3C4D5-1111-2222-3333-444455556666';
const stranger = 'FFFFFFFF-0000-4000-8000-000000000000';

let hub: ChannelHub;
let warnings: string[];
let owners: Map<number, (owner: Owner) => void>;
let channels: WsStorybookChannel[];
let apps: ScriptedApp[];

const portOf = (app: ScriptedApp): number =>
  (app.socket as unknown as { readonly _socket: Socket })._socket.localPort ?? 0;

/** Say whose the connection of `app` is, once the hub has asked. */
async function isOf(
  app: ScriptedApp,
  whose: string | null | Owner,
  port = portOf(app),
): Promise<void> {
  await expect.poll(() => owners.has(port)).toBe(true);
  const owner: Owner =
    typeof whose === 'string' ? { kind: 'simulator', udid: whose } : (whose ?? { kind: 'unknown' });
  owners.get(port)?.(owner);
  owners.delete(port);
}

function channelOf(udid: string, connectTimeoutMs = 2000): WsStorybookChannel {
  const options = { connectTimeoutMs, reportGraceMs: 30, warn: () => undefined };
  const channel = WsStorybookChannel.on(hub.connectionsOf(udid), options);
  channels.push(channel);
  return channel;
}

async function connect(): Promise<ScriptedApp> {
  const app = await connectApp(hub.port);
  apps.push(app);
  return app;
}

/** Play an app's start-up: its index, and its first story. */
function start(app: ScriptedApp, storyId = 'button--primary'): void {
  app.send('RN_GET_INDEX_RESPONSE', { index });
  app.send('storySpecified', { storyId, viewMode: 'story' });
  showStory(app, storyId);
}

/** Wait until `app` was told to show `storyId`. */
async function askedFor(app: ScriptedApp, storyId: string): Promise<void> {
  for (;;) {
    const { type, args } = await app.nextMessage();
    if (type === 'setCurrentStory' && JSON.stringify(args).includes(storyId)) return;
  }
}

const listen = (options: Partial<ChannelHubOptions> = {}): Promise<ChannelHub> =>
  ChannelHub.listen({
    port: 0,
    warn: (line) => warnings.push(line),
    ownerOf: ({ port }: Peer) => new Promise((resolve) => owners.set(port, resolve)),
    retryMs: 1,
    ...options,
  });

beforeEach(async () => {
  warnings = [];
  channels = [];
  apps = [];
  owners = new Map();
  hub = await listen();
});

afterEach(async () => {
  await Promise.all(channels.map((channel) => channel.close()));
  for (const { socket } of apps) socket.terminate();
  await hub.close();
});

describe('ChannelHub', () => {
  it('gives each app to the channel of its simulator, in whatever order they come', async () => {
    const [onPhone, onPad] = [channelOf(phone), channelOf(pad.toLowerCase())];
    const [padApp, phoneApp] = [await connect(), await connect()];
    await isOf(phoneApp, phone);
    await isOf(padApp, pad);
    start(padApp, 'chat--mine');
    start(phoneApp);
    await Promise.all([onPhone.getIndex(), onPad.getIndex()]);

    // Both are asked for the same story, and each channel must hear only its own app.
    const shown = [onPhone, onPad].map((channel) => channel.selectStory('chat--third', 2000));
    await Promise.all([askedFor(phoneApp, 'chat--third'), askedFor(padApp, 'chat--third')]);
    showStory(padApp, 'chat--third', { delay: 8 });
    showStory(phoneApp, 'chat--third', { delay: 7 });

    expect(await Promise.all(shown)).toMatchObject([
      { kind: 'rendered', parameters: { delay: 7 } },
      { kind: 'rendered', parameters: { delay: 8 } },
    ]);
    expect(warnings).toEqual([]);
  });

  it('keeps what an app says before anybody knows whose it is', async () => {
    const channel = channelOf(phone);
    const app = await connect();
    start(app);
    await expect.poll(() => owners.size).toBe(1);
    const indexed = channel.getIndex();
    await isOf(app, phone);

    expect((await indexed).map(({ id }) => id)).toEqual(['button--primary', 'chat--mine']);
  });

  it('tells a channel of an app that left while its owner was looked up', async () => {
    const channel = channelOf(phone);
    const app = await connect();
    const port = portOf(app);
    app.socket.terminate();
    await isOf(app, phone, port);

    await expect(channel.whenDisconnected()).resolves.toBeUndefined();
  });

  it('ends only the channel whose app went away', async () => {
    const [onPhone, onPad] = [channelOf(phone), channelOf(pad)];
    const [phoneApp, padApp] = [await connect(), await connect()];
    await isOf(phoneApp, phone);
    await isOf(padApp, pad);
    start(padApp);
    await onPad.getIndex();
    let padLeft = false;
    void onPad.whenDisconnected().then(() => (padLeft = true));
    phoneApp.socket.terminate();

    await onPhone.whenDisconnected();
    expect(padLeft).toBe(false);
  });
});

describe('ChannelHub and an app that is not of the run', () => {
  it('turns away one of another simulator, and goes on waiting for its own', async () => {
    const channel = channelOf(phone);
    const other = await connect();
    const left = new Promise((resolve) => other.socket.once('close', resolve));
    await isOf(other, stranger);
    await left;

    const own = await connect();
    await isOf(own, phone);
    start(own);
    expect(await channel.getIndex()).toHaveLength(2);
    expect(warnings).toEqual([`ignored an app on another simulator (${stranger})`]);
  });

  it('takes one that nobody knows for the only simulator, after looking three times', async () => {
    const channel = channelOf(phone);
    const app = await connect();
    for (let lookup = 0; lookup < 3; lookup += 1) await isOf(app, null);
    start(app);

    expect(await channel.getIndex()).toHaveLength(2);
  });

  it('never guesses between two, and says so when an app is missed', async () => {
    const [onPhone] = [channelOf(phone, 300), channelOf(pad)];
    const app = await connect();
    const left = new Promise((resolve) => app.socket.once('close', resolve));
    for (let lookup = 0; lookup < 3; lookup += 1) await isOf(app, null);
    await left;

    await expect(onPhone.getIndex()).rejects.toThrow(
      /did not connect within 300ms[^]*macOS did not say which simulator it runs on/,
    );
  });
});

const adb: Owner = { kind: 'program', command: 'adb -L tcp:5037 fork-server server' };

describe('ChannelHub and a program of the Mac', () => {
  it('turns away a program of the Mac, and goes on waiting for its own', async () => {
    const channel = channelOf(phone);
    const forwarded = await connect();
    const left = new Promise((resolve) => forwarded.socket.once('close', resolve));
    await isOf(forwarded, adb);
    await left;

    const own = await connect();
    await isOf(own, phone);
    start(own);
    expect(await channel.getIndex()).toHaveLength(2);
    expect(warnings).toEqual([
      `ignored a program on port ${hub.port} that is not on a simulator: ${adb.command}`,
    ]);
  });

  it('says it once of a program that keeps trying', async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const again = await connect();
      const left = new Promise((resolve) => again.socket.once('close', resolve));
      await isOf(again, adb);
      await left;
    }

    expect(warnings).toHaveLength(1);
  });

  it('lets a program pass connections on when --host asks for them', async () => {
    await hub.close();
    hub = await listen({ host: '127.0.0.1' });
    const channel = channelOf(phone);
    const app = await connect();
    await isOf(app, adb);
    start(app);

    expect(await channel.getIndex()).toHaveLength(2);
  });

  it('gives the connections of a simulator to one channel at a time', async () => {
    const channel = channelOf(phone);

    expect(() => channelOf(phone.toLowerCase())).toThrow('is being captured already');
    await channel.close();
    expect(() => channelOf(phone)).not.toThrow();
  });
});

describe('ChannelHub for an Android emulator', () => {
  it('takes them from adb for an Android app, but not from an app on a simulator', async () => {
    await hub.close();
    hub = await listen({ throughAdb: true });
    const channel = channelOf('emulator-5554');
    const onSimulator = await connect();
    const left = new Promise((resolve) => onSimulator.socket.once('close', resolve));
    await isOf(onSimulator, stranger);
    await left;

    const app = await connect();
    await isOf(app, adb);
    start(app);
    expect(await channel.getIndex()).toHaveLength(2);
  });

  it('adds its hint to the error when no app comes', async () => {
    await hub.close();
    hub = await listen({ throughAdb: true, hint: 'look at the manifest' });
    await expect(channelOf('emulator-5554', 50).getIndex()).rejects.toThrow(
      /did not connect within 50ms[^]*\n {2}look at the manifest$/,
    );
  });
});
