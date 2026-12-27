import type { FollowedSettings } from '@targus/core';
import { afterEach, describe, expect, it } from 'vitest';

import { WsStorybookChannel } from './ws-channel.adapter.ts';
import { allRead, showStory, startApp, type ScriptedApp } from './ws-channel.scripted-app.ts';

// The device's settings change under the running app (ADR 0065).

let channel: WsStorybookChannel | undefined;
let warnings: string[];

afterEach(async () => {
  await channel?.close();
  channel = undefined;
});

const light = { appearance: 'light', fontScale: 1 };
const darkHuge = { appearance: 'dark', fontScale: 3.571 };
const dark = { appearance: 'dark', fontScale: 1 };
const toDark: FollowedSettings = { appearance: 'dark', isOtherSize: false };
const toDarkUsual: FollowedSettings = { appearance: 'dark', isOtherSize: true };

/** An app gets six times this long to draw a change. */
const reportGraceMs = 50;

/** Have `app` mount its story anew when it is told to, with nothing new to say of its settings. */
function remounts(app: ScriptedApp): void {
  app.socket.on('message', (data: Buffer) => {
    if (!data.toString('utf8').includes('forceRemount')) return;
    app.send('storyRendered', 'button--primary');
  });
}

/** An app that draws in `drawn`, or whose `withTargus` is too old to say. */
async function start(drawn: object | null = light) {
  warnings = [];
  channel = await WsStorybookChannel.listen({
    port: 0,
    connectTimeoutMs: 2000,
    reportGraceMs,
    warn: (line) => warnings.push(line),
  });
  const app = await startApp(channel);
  app.send('targus/ready', {});
  if (drawn !== null) app.send('targus/settings', drawn);
  await allRead(channel, app);
  return { server: channel, app };
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const nothing = (): Promise<void> => Promise.resolve();

describe('WsStorybookChannel.followSettings', () => {
  it('waits for a slow app to draw every change, not only the first', async () => {
    const { server, app } = await start({ appearance: 'light', fontScale: 3.571 });
    const seen: string[] = [];
    const change = (): Promise<void> => {
      setTimeout(() => {
        seen.push('dark, still huge');
        app.send('targus/settings', darkHuge);
      }, 30);
      setTimeout(() => {
        seen.push('dark, as usual');
        app.send('targus/settings', dark);
      }, 90);
      return Promise.resolve();
    };

    expect(await server.followSettings(change, toDarkUsual, 2000)).toBe('drawn');

    expect(seen).toEqual(['dark, still huge', 'dark, as usual']);
    expect(warnings).toEqual([]);
  });

  it('does not take an app for idle that answers nothing while it draws', async () => {
    const { server, app } = await start();
    const change = (): Promise<void> => {
      app.hang();
      setTimeout(() => {
        app.send('targus/settings', dark);
      }, 200);
      return Promise.resolve();
    };

    expect(await server.followSettings(change, toDark, 2000)).toBe('drawn');
    expect(warnings).toEqual([]);
  });

  it('says so when the app is still drawing at the end of the time', async () => {
    const { server, app } = await start();
    app.hang();

    expect(await server.followSettings(nothing, toDark, 100)).toBe('late');
  });

  it('gives an app that cannot tell its turn', async () => {
    const { server, app } = await start(null);

    expect(await server.followSettings(nothing, toDark, 1000)).toBe('drawn');
    app.hang();
    expect(await server.followSettings(nothing, toDark, 50)).toBe('late');
    expect(warnings).toEqual([]);
  });
});

describe('WsStorybookChannel.followSettings with an app that keeps its settings', () => {
  it('warns once of an app that stays in light mode, and does not wait for it again', async () => {
    const { server, app } = await start();
    remounts(app);

    expect(await server.followSettings(nothing, toDark, 1000)).toBe('drawn');
    const started = performance.now();
    expect(await server.followSettings(nothing, toDark, 1000)).toBe('drawn');

    expect(performance.now() - started).toBeLessThan(reportGraceMs * 3);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('the app stays in light mode');
    expect(warnings[0]).toContain('"userInterfaceStyle": "automatic"');
  });

  it('waits again once the app has followed after all', async () => {
    const { server, app } = await start();
    remounts(app);
    await server.followSettings(nothing, toDark, 1000);
    app.send('targus/settings', dark);
    await server.followSettings(nothing, toDark, 1000);

    const slowly = async (): Promise<void> => {
      await pause(1);
      setTimeout(() => {
        app.send('targus/settings', light);
      }, 30);
    };
    const toLight: FollowedSettings = { appearance: 'light', isOtherSize: false };
    await server.followSettings(slowly, toLight, 1000);

    expect(warnings).toHaveLength(1);
  });

  it('warns once of an app that says nothing of its text size', async () => {
    const { server } = await start();
    const toHuge: FollowedSettings = { appearance: 'light', isOtherSize: true };

    await server.followSettings(nothing, toHuge, 1000);
    await server.followSettings(nothing, toHuge, 1000);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('does not say that it follows the text size');
  });
});

describe('WsStorybookChannel.selectStory for a story on screen that has failed', () => {
  /** Select `chat--mine`, which throws. */
  async function selectBroken(server: WsStorybookChannel, app: ScriptedApp) {
    const selection = server.selectStory('chat--mine', 1000);
    await app.nextMessage();
    showStory(app, 'chat--mine');
    app.send('targus/storyError', { storyId: 'chat--mine', message: 'too large' });
    expect(await selection).toEqual({ kind: 'error', message: 'too large' });
  }

  it('remounts it, and takes what it does then', async () => {
    const { server, app } = await start();
    await selectBroken(server, app);

    const again = server.selectStory('chat--mine', 1000);
    expect(await app.nextMessage()).toEqual({
      type: 'forceRemount',
      args: [{ storyId: 'chat--mine' }],
    });
    app.send('storyRendered', 'chat--mine');
    app.send('targus/storyParameters', { storyId: 'chat--mine' });

    expect(await again).toMatchObject({ kind: 'rendered' });
    expect(server.shownStory('chat--mine')).toEqual({ kind: 'shown' });
  });

  it('does so in a mode that is in force already', async () => {
    const { server, app } = await start();
    await selectBroken(server, app);

    const mode = { name: 'plain', globals: {}, viewport: null };
    const again = server.selectStory('chat--mine', 1000, mode);
    expect(await app.nextMessage()).toMatchObject({ type: 'forceRemount' });
    app.send('storyRendered', 'chat--mine');
    app.send('targus/storyParameters', { storyId: 'chat--mine' });

    expect(await again).toMatchObject({ kind: 'rendered' });
  });
});
