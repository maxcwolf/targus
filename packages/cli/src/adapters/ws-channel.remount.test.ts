import type { FollowedSettings } from '@targus/core';
import { afterEach, describe, expect, it } from 'vitest';

import { WsStorybookChannel } from './ws-channel.adapter.ts';
import { allRead, showStory, startApp, type ScriptedApp } from './ws-channel.scripted-app.ts';

// What a change of the settings takes beyond waiting (ADR 0042, ADR 0065): the app mounts the story
// anew for another text size, and the CLI has it mounted anew when a Modal keeps it from following.

let channel: WsStorybookChannel | undefined;
let warnings: string[];

afterEach(async () => {
  await channel?.close();
  channel = undefined;
});

const light = { appearance: 'light', fontScale: 1 };
const dark = { appearance: 'dark', fontScale: 1 };
const huge = { appearance: 'light', fontScale: 3.571 };
const toLight: FollowedSettings = { appearance: 'light', isOtherSize: false };
const toDark: FollowedSettings = { appearance: 'dark', isOtherSize: false };
const toHuge: FollowedSettings = { appearance: 'light', isOtherSize: true };

const story = 'chat--mine';
const nothing = (): Promise<void> => Promise.resolve();

interface Behaviour {
  readonly plays?: boolean;
  /** What the app sends once it has mounted a story anew because it was told to. */
  readonly remounted?: (app: ScriptedApp) => void;
  /** What it sends for a story that is selected. */
  readonly selected?: (app: ScriptedApp, storyId: string) => void;
}

const report = (app: ScriptedApp, storyId = story, more: object = {}): void => {
  app.send('targus/storyParameters', { storyId, surface: true, ...more });
};

const play = (app: ScriptedApp): void => {
  app.send('storyRenderPhaseChanged', { storyId: story, newPhase: 'playing' });
};

/** An app with `story` on screen in light mode; `log` is what it was asked. */
async function start({ plays = false, remounted, selected }: Behaviour = {}) {
  warnings = [];
  const server = await WsStorybookChannel.listen({
    port: 0,
    connectTimeoutMs: 2000,
    reportGraceMs: 50,
    warn: (line) => warnings.push(line),
  });
  channel = server;
  const app = await startApp(server);
  app.send('targus/ready', {});
  app.send('targus/settings', light);
  await allRead(server, app);
  const log: string[] = [];
  const render = (storyId: string, then?: (app: ScriptedApp, storyId: string) => void): void => {
    if (plays) play(app);
    then?.(app, storyId);
    app.send('storyRendered', storyId);
  };
  const replies: Record<string, (storyId: string) => void> = {
    setCurrentStory: (storyId) => {
      showStory(app, storyId);
      report(app, storyId);
      render(storyId, selected);
    },
    forceRemount: (storyId) => {
      app.send('targus/remounting', { storyId });
      report(app, storyId);
      render(storyId, remounted);
    },
    play: (storyId) => {
      render(storyId);
    },
  };
  const answer = async (): Promise<void> => {
    const { type, args } = await app.nextMessage();
    const { storyId, keepsMount } = (args[0] ?? {}) as { storyId: string; keepsMount?: true };
    if (type === 'targus/takeDown') log.push('down');
    else if (keepsMount === true) log.push(`play ${storyId}`);
    else log.push(`${type} ${storyId}`);
    replies[log.at(-1)?.split(' ')[0] ?? '']?.(storyId);
    void answer();
  };
  void answer();
  await server.selectStory(story, 1000);
  log.length = 0;
  return { server, app, log };
}

/** The text size changes, for which the app mounts the story anew and `draws` it. */
const resize = (app: ScriptedApp, draws: () => void) => (): Promise<void> => {
  app.send('targus/remounting', { storyId: story });
  app.send('targus/settings', huge);
  draws();
  return Promise.resolve();
};

describe('WsStorybookChannel.followSettings to another text size', () => {
  it('waits for the new story, whose images load again', async () => {
    const { server, app, log } = await start();
    let isReported = false;
    const change = resize(app, () => {
      setTimeout(() => {
        isReported = true;
        report(app);
      }, 100);
    });

    expect(await server.followSettings(change, toHuge, 2000)).toBe('drawn');

    expect(isReported).toBe(true);
    expect(log).toEqual([]);
  });

  it('runs the play function on the new story, and does not mount it again', async () => {
    const { server, app, log } = await start({ plays: true });

    const change = resize(app, () => {
      report(app, story, { missingImages: 1 });
    });
    expect(await server.followSettings(change, toHuge, 2000)).toBe('drawn');

    expect(log).toEqual([`play ${story}`]);
    expect(server.missingImages(story)).toBe(1);
  });

  it('is late when the play function does not end', async () => {
    const { server, app } = await start({ plays: true });
    const change = resize(app, () => {
      report(app);
      app.socket.removeAllListeners('message');
    });

    expect(await server.followSettings(change, toHuge, 200)).toBe('late');
  });

  it('knows that a story which threw at the size before works now, or the other way', async () => {
    const { server, app } = await start();
    const threw = resize(app, () => {
      app.send('targus/storyError', { storyId: story, message: 'too large' });
    });
    await server.followSettings(threw, toHuge, 2000);
    expect(server.shownStory(story)).toEqual({ kind: 'error', message: 'too large' });

    const works = (): Promise<void> => {
      app.send('targus/remounting', { storyId: story });
      report(app);
      app.send('targus/settings', light);
      return Promise.resolve();
    };
    await server.followSettings(works, toHuge, 2000);
    expect(server.shownStory(story)).toEqual({ kind: 'shown' });
  });
});

describe('WsStorybookChannel.followSettings while a Modal covers the app', () => {
  it('mounts the story anew, and the app then hears of the new appearance', async () => {
    const { server, log } = await start({
      remounted: (app) => {
        app.send('targus/settings', dark);
      },
    });

    expect(await server.followSettings(nothing, toDark, 1000)).toBe('drawn');

    expect(log).toEqual([`forceRemount ${story}`]);
    expect(warnings).toEqual([]);
  });

  it('says so when an app that has followed before does not after that', async () => {
    const { server, app, log } = await start();
    const follow = (): Promise<void> => {
      app.send('targus/settings', dark);
      return Promise.resolve();
    };
    expect(await server.followSettings(follow, toDark, 1000)).toBe('drawn');

    expect(await server.followSettings(nothing, toLight, 1000)).toBe('kept');

    expect(log).toEqual([`forceRemount ${story}`]);
    expect(warnings).toEqual([]);
  });

  it('is late when the app hangs on the new story', async () => {
    const { server } = await start({
      remounted: (app) => {
        app.hang();
      },
    });

    expect(await server.followSettings(nothing, toDark, 200)).toBe('late');
  });

  it('leaves a story alone that has a native dialog open, which would open again', async () => {
    const { server, app, log } = await start();
    app.send('targus/nativeDialog', {});

    await server.followSettings(nothing, toDark, 1000);

    expect(log).toEqual([]);
    expect(warnings).toHaveLength(1);
  });
});

describe('WsStorybookChannel with a story that sets the appearance itself', () => {
  const ownDark = { ...dark, ownAppearance: true };

  it('takes the story as it is, whatever the device is set to', async () => {
    const { server, app, log } = await start();
    app.send('targus/settings', ownDark);
    report(app, story, { missingImages: 1 });
    await expect.poll(() => server.missingImages(story)).toBe(1);

    expect(await server.followSettings(nothing, toLight, 1000)).toBe('drawn');

    expect(log).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('waits for the next story to be drawn in the usual one again', async () => {
    let isBack = false;
    const { server, app } = await start({
      selected: (drawing, storyId) => {
        if (storyId === story) return;
        drawing.send('targus/settings', dark);
        setTimeout(() => {
          isBack = true;
          drawing.send('targus/settings', light);
        }, 100);
      },
    });
    await server.followSettings(nothing, toLight, 1000);
    app.send('targus/settings', ownDark);

    await server.selectStory('button--primary', 1000);

    expect(isBack).toBe(true);
    expect(warnings).toEqual([]);
  });

  it('warns once when the app does not come back from it', async () => {
    const { server, app } = await start();
    await server.followSettings(nothing, toLight, 1000);
    app.send('targus/settings', dark);
    await server.selectStory('button--primary', 1000);
    app.send('targus/settings', light);
    await server.selectStory(story, 1000);
    app.send('targus/settings', dark);
    await server.selectStory('button--primary', 1000);

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('the app stays in dark mode');
    expect(warnings[0]).toContain('Appearance.setColorScheme');
  });
});

describe('WsStorybookChannel.takeDownStory', () => {
  it('has the app take the story down, which nothing brings back but a selection', async () => {
    const { server, log } = await start();

    server.takeDownStory();
    expect(await server.followSettings(nothing, toDark, 1000)).toBe('drawn');
    expect(log).toEqual(['down']);

    // Storybook would do nothing when asked for the story it has on screen.
    await server.selectStory(story, 1000);
    expect(log.at(-1)).toBe(`forceRemount ${story}`);
    await server.selectStory('button--primary', 1000);
    expect(log.at(-1)).toBe('setCurrentStory button--primary');
  });
});

describe('WsStorybookChannel.missingImages', () => {
  it('has what the story last said, and what the app said of it laid out higher', async () => {
    const { server, app } = await start();
    expect(server.missingImages(story)).toBe(0);
    report(app, story, { missingImages: 2 });
    await expect.poll(() => server.missingImages(story)).toBe(2);

    app.socket.on('message', (data: Buffer) => {
      const { type, args } = JSON.parse(data.toString('utf8')) as {
        type: string;
        args: { requestId: number }[];
      };
      if (type !== 'targus/surface') return;
      const size = { width: 390, height: 844 };
      const answer = { window: size, container: { y: 0, ...size }, lists: [], below: 0, above: 0 };
      app.send('targus/surfaceMeasured', {
        requestId: args[0]?.requestId,
        answer: { ...answer, modal: null, missingImages: 1 },
      });
    });
    const request = { height: 1200, offset: 0, awaitImages: true };
    expect(await server.surface(story, request)).not.toHaveProperty('missingImages');

    expect(server.missingImages(story)).toBe(1);
  });
});
