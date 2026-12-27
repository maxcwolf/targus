import { afterEach, describe, expect, it, vi } from 'vitest';

import { WsStorybookChannel } from './ws-channel.adapter.ts';
import { connectApp, index, showStory, startApp } from './ws-channel.scripted-app.ts';

// ADR 0057: a selection is answered only by the selected story, on screen. Each app below sends
// what Storybook RN 10.7 was seen to send on a simulator.

let channel: WsStorybookChannel | undefined;

async function listen(connectTimeoutMs = 2000, reportGraceMs = 30): Promise<WsStorybookChannel> {
  channel = await WsStorybookChannel.listen({ port: 0, connectTimeoutMs, reportGraceMs });
  return channel;
}

afterEach(async () => {
  await channel?.close();
  channel = undefined;
});

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether `promise` has settled by now. */
function watch(promise: Promise<unknown>): () => boolean {
  let settled = false;
  const done = (): void => {
    settled = true;
  };
  promise.then(done, done);
  return () => settled;
}

describe('WsStorybookChannel while the app starts up', () => {
  it('hands out the index only once the app has opened its first story', async () => {
    const server = await listen();
    const app = await connectApp(server.port);
    const stories = server.getIndex();
    const isDone = watch(stories);
    await app.nextMessage();
    app.send('RN_GET_INDEX_RESPONSE', { index });
    // Storybook says this, with no story, before it knows what to open.
    app.send('storyMissing');
    await wait(60);
    expect(isDone()).toBe(false);

    app.send('storySpecified', { storyId: 'button--primary', viewMode: 'story' });
    showStory(app, 'button--primary');

    expect(await stories).toHaveLength(2);
  });

  it('knows the first story opened when it was said before the index', async () => {
    const server = await listen();
    const app = await connectApp(server.port);
    app.send('storySpecified', { storyId: 'chat--mine', viewMode: 'story' });
    showStory(app, 'chat--mine');
    app.send('targus/storyParameters', { storyId: 'chat--mine' });
    const stories = server.getIndex();
    await app.nextMessage();
    app.send('RN_GET_INDEX_RESPONSE', { index });

    expect(await stories).toHaveLength(2);
  });

  it('goes on when the story the app wants to open does not exist', async () => {
    const server = await listen();
    const app = await connectApp(server.port);
    const stories = server.getIndex();
    await app.nextMessage();
    app.send('RN_GET_INDEX_RESPONSE', { index });
    app.send('storyMissing', 'gone--story');

    expect(await stories).toHaveLength(2);
  });
});

describe('WsStorybookChannel when the app does not start up', () => {
  it('says what to check when the app sends no index, or opens no story', async () => {
    const server = await listen(300);
    const app = await connectApp(server.port);
    await expect(server.getIndex()).rejects.toThrow(
      'the app connected but sent no story index within 300ms: check that it boots into on-device',
    );

    const stories = server.getIndex();
    app.send('RN_GET_INDEX_RESPONSE', { index });
    await expect(stories).rejects.toThrow('the app connected but opened no story within 300ms');
  });

  it('does not wait for a first story when the app has none', async () => {
    const server = await listen();
    const app = await connectApp(server.port);
    const stories = server.getIndex();
    await app.nextMessage();
    app.send('RN_GET_INDEX_RESPONSE', { index: { entries: {} } });

    expect(await stories).toEqual([]);
  });
});

describe('WsStorybookChannel with a slow story', () => {
  it('waits for the story itself, however long after storyRendered it mounts', async () => {
    const server = await listen();
    const app = await startApp(server);
    const selection = server.selectStory('chat--mine', 2000);
    const isDone = watch(selection);
    await app.nextMessage();
    showStory(app, 'chat--mine');
    await wait(120);
    expect(isDone()).toBe(false);

    app.send('targus/storyParameters', { storyId: 'chat--mine', targus: { delay: 5 } });

    expect(await selection).toMatchObject({ kind: 'rendered' });
  });

  it('fails a story that never mounts inside withTargus, and says where to look', async () => {
    const server = await listen();
    const app = await startApp(server);
    const selection = server.selectStory('chat--mine', 400);
    await app.nextMessage();
    showStory(app, 'chat--mine');

    await expect(selection).rejects.toThrow(
      /chat--mine never mounted inside withTargus.*put withTargus last in `decorators`/,
    );
  });

  it('says that the app is still busy when it never finishes the render', async () => {
    const server = await listen();
    const app = await startApp(server);
    const selection = server.selectStory('chat--mine', 400);
    await app.nextMessage();
    app.hang();
    showStory(app, 'chat--mine');
    void wait(500).then(app.wake);

    await expect(selection).rejects.toThrow('the app is still rendering chat--mine');
  });

  it('answers from the earlier report when the app had shown the story by itself', async () => {
    const server = await listen();
    const app = await startApp(server, 'chat--mine', { delay: 5 });
    const selection = server.selectStory('chat--mine', 1000);
    await app.nextMessage();
    // The tail of the app's own start-up render, then the answer to the selection.
    app.send('storyRendered', 'chat--mine');
    app.send('storyUnchanged', 'chat--mine');

    expect(await selection).toEqual({ kind: 'rendered', parameters: { delay: 5, skip: false } });
  });
});

describe('WsStorybookChannel with a slow story and no decorator', () => {
  async function selecting(timeoutMs: number) {
    const server = await listen();
    const app = await connectApp(server.port);
    const selection = server.selectStory('chat--mine', timeoutMs);
    await app.nextMessage();
    // Storybook sends `storyRendered` and only then does React block the JavaScript thread.
    app.hang();
    showStory(app, 'chat--mine');
    return { server, app, selection };
  }

  it('waits until the app answers a ping again', async () => {
    const { app, selection } = await selecting(2000);
    const isDone = watch(selection);
    await wait(120);
    expect(isDone()).toBe(false);

    app.socket.send(JSON.stringify({ type: 'pong' }));

    expect(await selection).toEqual({ kind: 'rendered', parameters: { delay: null, skip: false } });
  });

  it('fails the story when the app is still busy at the end', async () => {
    const { app, selection } = await selecting(400);
    void wait(500).then(app.wake);

    await expect(selection).rejects.toThrow('the app is still rendering chat--mine');
  });

  it('waits for the story once a decorator shows up after all', async () => {
    const { app, selection } = await selecting(2000);
    app.send('targus/storyParameters', { storyId: 'button--primary' });
    const isDone = watch(selection);
    await wait(120);
    expect(isDone()).toBe(false);

    app.send('targus/storyParameters', { storyId: 'chat--mine' });

    expect(await selection).toMatchObject({ kind: 'rendered' });
  });
});

describe('WsStorybookChannel when the app switches story by itself', () => {
  it('selects the story again', async () => {
    const server = await listen();
    const app = await startApp(server);
    const selection = server.selectStory('chat--mine', 2000);
    await app.nextMessage();
    app.send('currentStoryWasSet', { storyId: 'chat--mine' });
    showStory(app, 'button--primary');

    expect(await app.nextMessage()).toEqual({
      type: 'setCurrentStory',
      args: [{ storyId: 'chat--mine' }],
    });
    showStory(app, 'chat--mine');
    app.send('targus/storyParameters', { storyId: 'chat--mine' });
    expect(await selection).toMatchObject({ kind: 'rendered' });
    expect(server.shownStory('chat--mine')).toEqual({ kind: 'shown' });
  });

  it('gives up after a few times', async () => {
    const server = await listen();
    const app = await startApp(server);
    const selection = server.selectStory('chat--mine', 2000).catch((error: unknown) => error);
    for (let times = 0; times < 3; times += 1) {
      await app.nextMessage();
      app.send('currentStoryWasSet', { storyId: 'chat--mine' });
      app.send('currentStoryWasSet', { storyId: 'button--primary' });
    }

    expect(String(await selection)).toContain('keeps switching to button--primary by itself');
  });

  it('says so after the story had answered', async () => {
    const server = await listen();
    const app = await startApp(server);
    const selection = server.selectStory('chat--mine', 2000);
    await app.nextMessage();
    showStory(app, 'chat--mine');
    app.send('targus/storyParameters', { storyId: 'chat--mine' });
    await selection;
    expect(server.shownStory('chat--mine')).toEqual({ kind: 'shown' });

    showStory(app, 'button--primary');

    await vi.waitFor(() => {
      expect(server.shownStory('chat--mine')).toEqual({ kind: 'replaced', by: 'button--primary' });
    });
  });
});
