import { afterEach, describe, expect, it } from 'vitest';

import { NeverInFrontError } from '../capture/never-in-front-error.ts';
import { WsStorybookChannel } from './ws-channel.adapter.ts';
import { connectApp, index, showStory } from './ws-channel.scripted-app.ts';

// An app can draw its first story while the simulator still shows the home screen (ADR 0065).

let channel: WsStorybookChannel | undefined;

async function listen(connectTimeoutMs = 2000): Promise<WsStorybookChannel> {
  channel = await WsStorybookChannel.listen({ port: 0, connectTimeoutMs, reportGraceMs: 10 });
  return channel;
}

afterEach(async () => {
  await channel?.close();
  channel = undefined;
});

/** Connect an app that shows its first story, and says `ready` with it. */
async function startBehind(server: WsStorybookChannel, ready: unknown = { tellsFront: true }) {
  const app = await connectApp(server.port);
  app.socket.on('message', (data: Buffer) => {
    if (!data.toString('utf8').includes('RN_GET_INDEX')) return;
    app.send('RN_GET_INDEX_RESPONSE', { index });
    app.send('storySpecified', { storyId: 'button--primary' });
    app.send('targus/ready', ready);
    showStory(app, 'button--primary');
    app.send('targus/storyParameters', { storyId: 'button--primary' });
  });
  return app;
}

const isPending = (work: Promise<unknown>): Promise<boolean> => {
  const later = new Promise<boolean>((resolve) => setTimeout(resolve, 50, true));
  return Promise.race([work.then(() => false), later]);
};

describe('WsStorybookChannel and an app that is not in front yet', () => {
  it('waits for the app to say that it is', async () => {
    const server = await listen();
    const app = await startBehind(server);
    const indexed = server.getIndex();
    expect(await isPending(indexed)).toBe(true);

    app.send('targus/inFront', {});

    expect(await indexed).toHaveLength(2);
  });

  it('waits again when the app is started again', async () => {
    const server = await listen();
    const app = await startBehind(server);
    app.send('targus/inFront', {});
    await server.getIndex();
    const started: Awaited<ReturnType<typeof startBehind>>[] = [];

    const relaunched = server.relaunch(async () => {
      started.push(await startBehind(server));
    });
    expect(await isPending(relaunched)).toBe(true);
    started[0]?.send('targus/inFront', {});

    await relaunched;
  });

  it('fails when the app never comes to the front', async () => {
    const server = await listen(80);
    await startBehind(server);

    await expect(server.getIndex()).rejects.toThrow(
      'the app opened its first story but did not come to the front within',
    );
  });

  it.each([{}, 'yes'])('does not wait for an older withTargus, which says %j', async (ready) => {
    const server = await listen();
    await startBehind(server, ready);

    expect(await server.getIndex()).toHaveLength(2);
  });
});

/** Its `withTargus` comes after the first story, as when a decorator outside it loads fonts first. */
async function startLate(server: WsStorybookChannel) {
  const app = await connectApp(server.port);
  const indexed = server.getIndex();
  await app.nextMessage();
  app.send('RN_GET_INDEX_RESPONSE', { index });
  app.send('storySpecified', { storyId: 'button--primary' });
  showStory(app, 'button--primary');
  await indexed;
  app.send('targus/ready', { tellsFront: true });
  app.send('targus/storyParameters', { storyId: 'button--primary' });
  const selected = server.selectStory('chat--mine', 2000);
  await app.nextMessage();
  showStory(app, 'chat--mine');
  app.send('targus/storyParameters', { storyId: 'chat--mine' });
  return { app, selected };
}

describe('WsStorybookChannel and an app that says only later that it can tell', () => {
  it('waits for it before a story counts as shown', async () => {
    const { app, selected } = await startLate(await listen());
    expect(await isPending(selected)).toBe(true);

    app.send('targus/inFront', {});

    expect((await selected).kind).toBe('rendered');
  });

  it('fails when the app never comes to the front', async () => {
    const { selected } = await startLate(await listen(80));

    await expect(selected).rejects.toThrow(NeverInFrontError);
  });
});
