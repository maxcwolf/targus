import { afterEach, describe, expect, it } from 'vitest';

import { WsStorybookChannel } from './ws-channel.adapter.ts';
import { connectApp, index, showStory, startApp } from './ws-channel.scripted-app.ts';

// What only the app can say about its screen (ADR 0062): a spinner, and a native dialog.

let channel: WsStorybookChannel | undefined;

async function start() {
  channel = await WsStorybookChannel.listen({
    port: 0,
    connectTimeoutMs: 2000,
    reportGraceMs: 10,
  });
  return { server: channel, app: await startApp(channel) };
}

/** An app whose `withTargus` answers the CLI's questions. */
async function startReady() {
  const started = await start();
  started.app.send('targus/ready', {});
  started.app.send('targus/storyParameters', { storyId: 'chat--mine' });
  await expect.poll(() => started.server.shownStory('button--primary').kind).toBe('replaced');
  return started;
}

afterEach(async () => {
  await channel?.close();
  channel = undefined;
});

describe('WsStorybookChannel.isAnimating', () => {
  it.each([true, false])('asks the app, which answers %s', async (animating) => {
    const { server, app } = await startReady();

    const answer = server.isAnimating();
    expect(await app.nextMessage()).toEqual({ type: 'targus/isAnimating', args: [] });
    app.send('targus/animating', { animating });

    expect(await answer).toBe(animating);
  });

  it('takes an answer it cannot read for a still story', async () => {
    const { server, app } = await startReady();

    const answer = server.isAnimating();
    app.send('targus/animating', 'yes');

    expect(await answer).toBe(false);
  });

  it('takes a story for still when the app does not answer', async () => {
    const { server } = await startReady();

    expect(await server.isAnimating()).toBe(false);
  });

  it('does not ask an app with an older withTargus, or with none', async () => {
    const { server, app } = await start();

    expect(await server.isAnimating()).toBe(false);

    const next = app.nextMessage().then(() => 'asked');
    const quiet = new Promise((resolve) => setTimeout(resolve, 30, 'quiet'));
    expect(await Promise.race([next, quiet])).toBe('quiet');
  });
});

describe('WsStorybookChannel with an app that has said it is ready', () => {
  it('waits for a first story whose images take their time, instead of its grace', async () => {
    const server = await WsStorybookChannel.listen({
      port: 0,
      connectTimeoutMs: 2000,
      reportGraceMs: 10,
    });
    channel = server;
    const app = await connectApp(server.port);
    const indexed = server.getIndex();
    await app.nextMessage();
    app.send('RN_GET_INDEX_RESPONSE', { index });
    app.send('storySpecified', { storyId: 'button--primary' });
    showStory(app, 'button--primary');
    app.send('targus/ready', {});
    await indexed;
    let reported = false;
    setTimeout(() => {
      reported = true;
      app.send('targus/storyParameters', { storyId: 'button--primary' });
    }, 100);

    const selection = server.selectStory('button--primary', 1000);
    expect(await app.nextMessage()).toMatchObject({ type: 'setCurrentStory' });
    app.send('storyUnchanged', 'button--primary');

    expect(await selection).toMatchObject({ kind: 'rendered' });
    expect(reported).toBe(true);
  });
});

describe('WsStorybookChannel.relaunch', () => {
  it('starts the app again after a native dialog, without calling it a crash', async () => {
    const { server, app } = await start();
    let crashed = false;
    void server.whenDisconnected().then(() => (crashed = true));
    app.send('targus/nativeDialog', {});
    app.send('targus/storyParameters', { storyId: 'button--primary' });
    await expect.poll(() => server.dialogOpened).toBe(true);
    const closed = new Promise((resolve) => app.socket.once('close', resolve));

    await server.relaunch(async () => {
      await closed;
      const next = await connectApp(server.port);
      next.socket.on('message', (data: Buffer) => {
        if (!data.toString('utf8').includes('RN_GET_INDEX')) return;
        next.send('RN_GET_INDEX_RESPONSE', { index });
        next.send('storySpecified', { storyId: 'button--primary' });
        next.send('targus/storyParameters', { storyId: 'button--primary' });
      });
    });

    expect(server.dialogOpened).toBe(false);
    expect(crashed).toBe(false);
  });

  it('fails when the app does not come back', async () => {
    const { server } = await start();
    Reflect.set(server, 'connectTimeoutMs', 50);

    await expect(server.relaunch(() => Promise.resolve())).rejects.toThrow('did not connect');
  });
});

describe('WsStorybookChannel.relaunch and crashes', () => {
  it('starts an app again that has crashed, and hears of its next crash', async () => {
    const { server, app } = await start();
    app.socket.terminate();
    await server.whenDisconnected();

    let next: Awaited<ReturnType<typeof startApp>> | undefined;
    const relaunched = server.relaunch(async () => {
      next = await connectApp(server.port);
      const started = next;
      started.socket.on('message', () => {
        started.send('RN_GET_INDEX_RESPONSE', { index: { entries: {} } });
      });
    });
    let crashes = 0;
    void server.whenDisconnected().then(() => (crashes += 1));
    await relaunched;
    expect(crashes).toBe(0);

    next?.socket.terminate();
    await expect.poll(() => crashes).toBe(1);
  });

  it('reports a crash after the relaunch as one', async () => {
    const { server } = await start();
    let next: Awaited<ReturnType<typeof startApp>> | undefined;
    await server.relaunch(async () => {
      next = await connectApp(server.port);
      const app = next;
      app.socket.on('message', () => {
        app.send('RN_GET_INDEX_RESPONSE', { index: { entries: {} } });
      });
    });

    next?.socket.terminate();

    await expect(server.whenDisconnected()).resolves.toBeUndefined();
  });
});
