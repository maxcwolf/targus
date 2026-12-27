import { afterEach, describe, expect, it, vi } from 'vitest';

import { SurfaceError } from '../capture/surface-error.ts';
import { WsStorybookChannel } from './ws-channel.adapter.ts';
import { startApp } from './ws-channel.scripted-app.ts';

// Asking the app to lay a story out higher than the screen (ADR 0071).

const measured = {
  window: { width: 393, height: 852 },
  container: { y: 0, width: 393, height: 1200 },
  lists: [{ content: 712, shown: 700, modal: false }],
  below: 0,
  above: 0,
  modal: null,
};
const request = { height: 1200, offset: 40 };
const storyId = 'button--primary';

let channel: WsStorybookChannel | undefined;

async function start(report?: object) {
  channel = await WsStorybookChannel.listen({
    port: 0,
    connectTimeoutMs: 2000,
    reportGraceMs: 10,
  });
  const app = await startApp(channel);
  if (report !== undefined) {
    app.send('targus/storyParameters', { storyId, ...report });
    app.send('targus/storyError', { storyId: 'chat--mine', message: 'seen' });
    const listening = channel;
    await expect.poll(() => listening.shownStory('chat--mine').kind).toBe('error');
  }
  return { server: channel, app };
}

afterEach(async () => {
  vi.useRealTimers();
  await channel?.close();
  channel = undefined;
});

describe('WsStorybookChannel.surface', () => {
  it('asks the app, and takes the answer to this question only', async () => {
    const { server, app } = await start({ surface: true });

    const first = server.surface(storyId, request);
    const asked = await app.nextMessage();
    expect(asked).toEqual({
      type: 'targus/surface',
      args: [{ requestId: 1, storyId, ...request }],
    });
    app.send('targus/surfaceMeasured', { requestId: 0, answer: { error: 'an old one' } });
    app.send('targus/surfaceMeasured', { requestId: 1, answer: measured });

    expect(await first).toEqual(measured);
  });

  it('rejects with what the app says', async () => {
    const { server, app } = await start({ surface: true });

    const answer = server.surface(storyId, request);
    await app.nextMessage();
    app.send('targus/surfaceMeasured', { requestId: 1, answer: { error: 'no container' } });

    await expect(answer).rejects.toThrow('no container');
  });

  it('does not ask an app with an older withTargus', async () => {
    const { server } = await start({});

    await expect(server.surface(storyId, request)).rejects.toThrow('update @targus/react-native');
  });

  it('gives up on an app that does not answer', async () => {
    const { server } = await start({ surface: true });
    vi.useFakeTimers({ toFake: ['setTimeout'] });

    const refused = server.surface(storyId, request).catch(String);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(await refused).toContain('did not answer');
  });

  it('fails otherwise when the app is gone, before the question or after it', async () => {
    const { server, app } = await start({ surface: true });

    const asked = server.surface(storyId, request).catch((error: unknown) => error);
    await app.nextMessage();
    app.socket.terminate();
    const errors = [
      await asked,
      await server.surface(storyId, request).catch((error: unknown) => error),
    ];

    for (const error of errors) {
      expect(String(error)).toContain('closed its Storybook channel');
      expect(error).not.toBeInstanceOf(SurfaceError);
    }
  });
});

describe('WsStorybookChannel.surface of an app without withTargus', () => {
  it('says that it is needed, and links the guide', async () => {
    channel = await WsStorybookChannel.listen({ port: 0, connectTimeoutMs: 100 });

    await expect(channel.surface(storyId, request)).rejects.toThrow(
      // Not a path in our repository, which a customer cannot open.
      'add withTargus (https://github.com/maxcwolf/targus/blob/main/docs/guide/prepare-your-app.md#2-add-the-withtargus-decorator)',
    );
  });
});
