import type { CaptureMode } from '@targus/core';
import { afterEach, describe, expect, it } from 'vitest';

import { WsStorybookChannel } from './ws-channel.adapter.ts';
import { showStory, startApp, type ScriptedApp } from './ws-channel.scripted-app.ts';

// Modes on a device (ADR 0062): Storybook's globals change over the channel, and it renders the
// story on screen again.

let channel: WsStorybookChannel | undefined;

afterEach(async () => {
  await channel?.close();
  channel = undefined;
});

const initialGlobals = { theme: 'light', locale: 'en' };
const dark: CaptureMode = { name: 'dark', globals: { theme: 'dark' }, viewport: null };
const french: CaptureMode = { name: 'french', globals: { locale: 'fr' }, viewport: null };
const undeclared: CaptureMode = { name: 'dense', globals: { density: 'compact' }, viewport: null };
const targus = { modes: { dark: { theme: 'dark' }, french: { locale: 'fr' } } };

interface Behaviour {
  /** What the app sends once it has drawn `storyId` in `theme`; by default the decorator's report. */
  readonly draw?: (app: ScriptedApp, storyId: string, theme: unknown) => void;
  /** Each story has a play function; Storybook does not run it when only the globals change. */
  readonly plays?: boolean;
}

const report = (app: ScriptedApp, storyId: string): void => {
  app.send('targus/storyParameters', { storyId, targus });
};

/** An app that behaves as Storybook RN does with globals; `log` is what it was asked. */
async function start({ draw = report, plays = false }: Behaviour = {}) {
  channel = await WsStorybookChannel.listen({
    port: 0,
    connectTimeoutMs: 2000,
    reportGraceMs: 20,
    hangGraceMs: 50,
  });
  const app = await startApp(channel);
  const log: string[] = [];
  let shown = 'button--primary';
  let globals: Record<string, unknown> = initialGlobals;
  const answer = async (): Promise<void> => {
    const { type, args } = await app.nextMessage();
    const payload = args[0] as { storyId: string; globals: Record<string, unknown> };
    log.push(
      `${type} ${type === 'updateGlobals' ? JSON.stringify(payload.globals) : payload.storyId}`,
    );
    if (type === 'updateGlobals') {
      const declared = Object.entries(payload.globals).filter(([name]) => name in initialGlobals);
      globals = { ...globals, ...Object.fromEntries(declared) };
      app.send('globalsUpdated', { initialGlobals, userGlobals: globals });
    }
    if (type === 'setCurrentStory') {
      shown = payload.storyId;
      showStory(app, shown, targus);
    }
    if (type !== 'updateGlobals' && plays) {
      app.send('storyRenderPhaseChanged', { storyId: shown, newPhase: 'playing' });
    }
    if (type !== 'forceRemount') draw(app, shown, globals.theme);
    app.send('storyRendered', shown);
    void answer();
  };
  void answer();
  return { server: channel, app, log };
}

describe('WsStorybookChannel with modes', () => {
  it('draws the story on screen again in the globals of each mode', async () => {
    const { server, log } = await start();

    const first = await server.selectStory('chat--mine', 1000);
    const inDark = await server.selectStory('chat--mine', 1000, dark);
    const inFrench = await server.selectStory('chat--mine', 1000, french);

    expect(server.supportsModes).toBe(true);
    expect(first).toMatchObject({ kind: 'rendered', parameters: { modes: [dark, french] } });
    expect(inDark).toEqual(first);
    expect(inFrench).toEqual(first);
    expect(log).toEqual([
      'setCurrentStory chat--mine',
      'updateGlobals {"theme":"dark"}',
      'updateGlobals {"theme":"light","locale":"fr"}',
    ]);
  });

  it('puts the globals back before it selects the next story', async () => {
    const { server, log } = await start();
    await server.selectStory('chat--mine', 1000);
    await server.selectStory('chat--mine', 1000, dark);

    await server.selectStory('button--primary', 1000);

    expect(log.slice(-2)).toEqual([
      'updateGlobals {"theme":"light"}',
      'setCurrentStory button--primary',
    ]);
  });

  it('does not draw again for a mode whose globals are in force', async () => {
    const { server, log } = await start();
    await server.selectStory('chat--mine', 1000);
    await server.selectStory('chat--mine', 1000, dark);

    const again = await server.selectStory('chat--mine', 1000, { ...dark, name: 'night' });

    expect(again).toMatchObject({ kind: 'rendered' });
    expect(log).toHaveLength(2);
  });

  it('selects a story that is not on screen after the globals have changed', async () => {
    const { server, log } = await start();

    const selection = await server.selectStory('chat--mine', 1000, dark);

    expect(selection).toMatchObject({ kind: 'rendered' });
    expect(log).toEqual(['updateGlobals {"theme":"dark"}', 'setCurrentStory chat--mine']);
  });
});

describe('WsStorybookChannel with a mode of a story it did not put on screen', () => {
  it('selects a story again that the app opened by itself, and then draws it in the mode', async () => {
    const { server, log } = await start({ plays: true });

    const selection = await server.selectStory('button--primary', 1000, dark);

    expect(selection).toMatchObject({ kind: 'rendered' });
    expect(log.slice(0, 2)).toEqual([
      'updateGlobals {"theme":"dark"}',
      'setCurrentStory button--primary',
    ]);
  });

  it('selects a story again that a late story before it was drawn over', async () => {
    const { server, app, log } = await start();
    await server.selectStory('chat--mine', 1000, dark);
    app.send('storyRendered', 'button--primary');
    await expect.poll(() => server.shownStory('chat--mine').kind).toBe('replaced');

    await server.selectStory('chat--mine', 1000, dark);

    expect(log.at(-1)).toBe('setCurrentStory chat--mine');
    expect(server.shownStory('chat--mine')).toEqual({ kind: 'shown' });
  });
});

describe('WsStorybookChannel with a mode it cannot simply draw', () => {
  it('refuses a mode with a global the Storybook does not have', async () => {
    const { server } = await start();
    await server.selectStory('chat--mine', 1000);

    const selection = await server.selectStory('chat--mine', 1000, undeclared);

    expect(selection).toEqual({
      kind: 'error',
      message:
        "the mode dense sets a global the app's Storybook does not have (density): add it to " +
        '`initialGlobals` or `globalTypes` in .rnstorybook/preview',
    });
  });

  it('captures the modes of a story that throws only without one', async () => {
    const { server } = await start({
      draw: (app, storyId, theme) => {
        if (theme === 'dark') report(app, storyId);
        else app.send('targus/storyError', { storyId, message: 'no theme', targus });
      },
    });

    const first = await server.selectStory('chat--mine', 1000);
    const inDark = await server.selectStory('chat--mine', 1000, dark);
    const inFrench = await server.selectStory('chat--mine', 1000, french);

    expect(first).toMatchObject({ kind: 'rendered', parameters: { modes: [dark, french] } });
    expect(inDark).toMatchObject({ kind: 'rendered' });
    expect(inFrench).toEqual({ kind: 'error', message: 'no theme' });
  });

  it('runs the play function of a story again in each mode', async () => {
    const { server, log } = await start({ plays: true });
    await server.selectStory('chat--mine', 1000);

    const inDark = await server.selectStory('chat--mine', 1000, dark);

    expect(inDark).toMatchObject({ kind: 'rendered' });
    expect(log.slice(-2)).toEqual(['updateGlobals {"theme":"dark"}', 'forceRemount chat--mine']);
  });
});

describe('WsStorybookChannel with a mode the app does not answer', () => {
  it('still captures a mode when an older decorator does not report the new render', async () => {
    let reports = 0;
    const { server } = await start({
      draw: (app, storyId) => {
        reports += 1;
        if (reports === 1) report(app, storyId);
      },
    });
    await server.selectStory('chat--mine', 1000);

    expect(await server.selectStory('chat--mine', 1000, dark)).toMatchObject({ kind: 'rendered' });
  });
});

describe('WsStorybookChannel with a mode that takes the app a while', () => {
  it('waits for the report of the new render, which images can hold up', async () => {
    let reported = false;
    const { server, app } = await start({
      draw: (drawing, storyId, theme) => {
        if (theme !== 'dark') report(drawing, storyId);
        else
          setTimeout(() => {
            reported = true;
            report(drawing, storyId);
          }, 60);
      },
    });
    app.send('targus/ready', {});
    await server.selectStory('chat--mine', 1000);

    await server.selectStory('chat--mine', 1000, dark);

    expect(reported).toBe(true);
  });

  it('knows of a dialog that the app opened as it answered, before the first mode', async () => {
    const { server, app } = await start();
    app.socket.on('message', (data: Buffer) => {
      if (!data.toString('utf8').includes('setCurrentStory')) return;
      setImmediate(() => {
        app.send('targus/nativeDialog', {});
      });
    });

    await server.selectStory('chat--mine', 1000);

    expect(server.dialogOpened).toBe(true);
  });
});

describe('WsStorybookChannel with a mode of an app that hangs', () => {
  it('does not blame the globals of a mode on an app that hangs', async () => {
    const { server, app } = await start();
    await server.selectStory('chat--mine', 1000);
    app.hang();

    await expect(server.selectStory('chat--mine', 100, undeclared)).rejects.toThrow(
      'the app stopped responding while it showed chat--mine',
    );
  });

  it('says so when the app hangs in a mode', async () => {
    const { server, app } = await start({
      draw: (drawing, storyId, theme) => {
        if (theme === 'dark') drawing.hang();
        else report(drawing, storyId);
      },
    });
    await server.selectStory('chat--mine', 1000);
    app.hang();

    await expect(server.selectStory('chat--mine', 100, dark)).rejects.toThrow(
      'the app stopped responding while it showed chat--mine',
    );
  });
});
