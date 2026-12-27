import type { FollowedSettings } from '@targus/core';
import { afterEach, describe, expect, it } from 'vitest';

import { WsStorybookChannel } from './ws-channel.adapter.ts';
import { allRead, showStory, startApp, type ScriptedApp } from './ws-channel.scripted-app.ts';

// Storybook tears its render down for `forceRemount`. Asked for that story after it, it renders it
// again and does not say `storyUnchanged`, but React keeps it mounted: `withTargus` is not heard.

let channel: WsStorybookChannel | undefined;

afterEach(async () => {
  await channel?.close();
  channel = undefined;
});

const first = 'button--primary';
const light = { appearance: 'light', fontScale: 1 };
const huge = { appearance: 'light', fontScale: 3.571 };
const toDark: FollowedSettings = { appearance: 'dark', isOtherSize: false };
const toHuge: FollowedSettings = { appearance: 'light', isOtherSize: true };

type Report = (app: ScriptedApp) => void;

const mounted: Report = (app) => {
  app.send('targus/storyParameters', { storyId: first, surface: true, missingImages: 1 });
};
const crashed: Report = (app) => {
  app.send('targus/storyError', { storyId: first, message: 'no such icon' });
};

/** A light-only app that has opened `first` by itself; `report` is what comes of mounting it. */
async function start(plays = false, report = mounted) {
  const server = await WsStorybookChannel.listen({
    port: 0,
    connectTimeoutMs: 2000,
    reportGraceMs: 50,
    warn: () => undefined,
  });
  channel = server;
  const app = await startApp(server, first);
  const play = (): void => {
    if (plays) app.send('storyRenderPhaseChanged', { storyId: first, newPhase: 'playing' });
  };
  play();
  app.send('storyRendered', first);
  app.send('targus/ready', {});
  app.send('targus/settings', light);
  await allRead(server, app);
  const log: string[] = [];
  const answer = async (): Promise<void> => {
    const { type, args } = await app.nextMessage();
    const { keepsMount } = (args[0] ?? {}) as { keepsMount?: true };
    log.push(keepsMount === true ? 'play' : type);
    if (type === 'forceRemount' && keepsMount !== true) {
      app.send('targus/remounting', { storyId: first });
      report(app);
    }
    play();
    if (type === 'setCurrentStory') showStory(app, first);
    else app.send('storyRendered', first);
    void answer();
  };
  void answer();
  return { server, app, log };
}

const nothing = (): Promise<void> => Promise.resolve();

describe('WsStorybookChannel.selectStory for a story that Storybook has torn down', () => {
  it('knows that the story the app opened, mounted anew for dark mode, is still there', async () => {
    const { server, log } = await start();
    await server.followSettings(nothing, toDark, 1000);

    expect(await server.selectStory(first, 500)).toMatchObject({ kind: 'rendered' });

    expect(log).toEqual(['forceRemount', 'setCurrentStory']);
    expect(server.missingImages(first)).toBe(1);
  });

  it('knows it of one whose play function was run again', async () => {
    const { server, app, log } = await start(true);
    const resize = (): Promise<void> => {
      app.send('targus/remounting', { storyId: first });
      app.send('targus/settings', huge);
      mounted(app);
      return Promise.resolve();
    };
    await server.followSettings(resize, toHuge, 1000);

    expect(await server.selectStory(first, 500)).toMatchObject({ kind: 'rendered' });

    expect(log).toEqual(['play', 'setCurrentStory']);
  });

  it('still says what has come of it when it threw', async () => {
    const { server } = await start(false, crashed);
    await server.followSettings(nothing, toDark, 1000);

    expect(await server.selectStory(first, 500)).toMatchObject({
      kind: 'error',
      message: expect.stringContaining('no such icon') as string,
    });
  });

  it('waits for the story to be mounted when the app has shown another one since', async () => {
    const { server, app } = await start();
    await server.followSettings(nothing, toDark, 1000);
    showStory(app, 'chat--mine');
    app.send('targus/storyParameters', { storyId: 'chat--mine' });
    await expect.poll(() => server.shownStory(first).kind).toBe('replaced');

    await expect(server.selectStory(first, 300)).rejects.toThrow('never mounted');
  });
});
