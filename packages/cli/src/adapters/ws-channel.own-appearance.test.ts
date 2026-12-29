import type { FollowedSettings } from '@targus/core';
import { afterEach, describe, expect, it } from 'vitest';

import { WsStorybookChannel } from './ws-channel.adapter.ts';
import { allRead, showStory, startApp, type ScriptedApp } from './ws-channel.scripted-app.ts';

// Stories that set the appearance of the app themselves (ADR 0065).

let channel: WsStorybookChannel | undefined;

afterEach(async () => {
  await channel?.close();
  channel = undefined;
});

const light = { appearance: 'light', fontScale: 1 };
const dark = { appearance: 'dark', fontScale: 1 };
const ownDark = { ...dark, ownAppearance: true };
const toLight: FollowedSettings = { appearance: 'light', isOtherSize: false };
const toDark: FollowedSettings = { appearance: 'dark', isOtherSize: false };
const nothing = (): Promise<void> => Promise.resolve();

/** An app that has opened `button--primary` by itself, drawn in `drawn`. */
async function start(drawn: object, fadeMs = 0) {
  const warnings: string[] = [];
  const server = await WsStorybookChannel.listen({
    port: 0,
    connectTimeoutMs: 2000,
    reportGraceMs: 50,
    fadeMs,
    warn: (line) => warnings.push(line),
  });
  channel = server;
  const app = await startApp(server);
  app.send('targus/ready', {});
  app.send('targus/settings', drawn);
  await allRead(server, app);
  return { server, app, warnings };
}

const rendered = (app: ScriptedApp, storyId: string): void => {
  app.send('storyRendered', storyId);
  app.send('targus/storyParameters', { storyId });
};

/** Mount stories as they are asked for, and draw them in `drawn` when that is the app's own. */
function answer(app: ScriptedApp, drawn: object): void {
  app.socket.on('message', (data: Buffer) => {
    const { type, args = [] } = JSON.parse(data.toString('utf8')) as {
      type: string;
      args?: { storyId: string }[];
    };
    const storyId = args[0]?.storyId ?? '';
    if (type === 'setCurrentStory') showStory(app, storyId);
    if (type !== 'setCurrentStory' && type !== 'forceRemount') return;
    app.send('targus/settings', drawn);
    rendered(app, storyId);
  });
}

describe('WsStorybookChannel with a story that sets the appearance itself', () => {
  it('knows that the story the app has opened by itself keeps it when it is selected', async () => {
    const { server, app, warnings } = await start(ownDark);
    await server.followSettings(nothing, toLight, 1000);

    const selected = server.selectStory('button--primary', 1000);
    await app.nextMessage();
    app.send('storyUnchanged', 'button--primary');
    await selected;

    expect(server.ownAppearance()).toBe('dark');
    expect(warnings).toEqual([]);
  });

  it('says so until another story is selected', async () => {
    const { server, app } = await start(ownDark);
    answer(app, light);
    expect(server.ownAppearance()).toBe('dark');

    await server.selectStory('chat--mine', 1000);

    expect(server.ownAppearance()).toBeNull();
  });

  it('does not take that for an app that follows the device', async () => {
    const { server, app, warnings } = await start(ownDark);
    expect(await server.followSettings(nothing, toDark, 1000)).toBe('drawn');
    server.takeDownStory();
    await app.nextMessage();
    // First the app says that it is no longer of the story's choice, then that it has left it.
    app.send('targus/settings', dark);
    await allRead(server, app);
    const back = (): Promise<void> => {
      app.send('targus/settings', light);
      return Promise.resolve();
    };
    expect(await server.followSettings(back, toLight, 1000)).toBe('drawn');
    answer(app, light);
    await server.selectStory('chat--mine', 1000);

    expect(await server.followSettings(nothing, toDark, 1000)).toBe('drawn');

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"userInterfaceStyle": "automatic"');
  });
});

describe('WsStorybookChannel while iOS fades the app into another appearance', () => {
  const fadeMs = 150;
  const goes = (app: ScriptedApp, drawn: object) => (): Promise<void> => {
    app.send('targus/settings', drawn);
    return Promise.resolve();
  };
  const timed = async (work: Promise<unknown>): Promise<number> => {
    const started = performance.now();
    await work;
    return performance.now() - started;
  };

  it('waits for the end of it, after a change of the device and after a selection', async () => {
    const { server, app } = await start(light, fadeMs);

    const toOther = server.followSettings(goes(app, dark), toDark, 1000);
    expect(await timed(toOther)).toBeGreaterThan(fadeMs - 10);

    await server.followSettings(goes(app, light), toLight, 1000);
    app.send('targus/settings', ownDark);
    await expect.poll(() => server.ownAppearance()).toBe('dark');
    answer(app, light);
    expect(await timed(server.selectStory('chat--mine', 1000))).toBeGreaterThan(fadeMs - 10);
  });

  it('does not wait when the appearance stays', async () => {
    const { server } = await start(light, 5000);

    expect(await server.followSettings(nothing, toLight, 1000)).toBe('drawn');
  });
});
