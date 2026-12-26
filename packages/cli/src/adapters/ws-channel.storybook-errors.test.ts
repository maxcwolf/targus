import { afterEach, describe, expect, it } from 'vitest';

import { WsStorybookChannel } from './ws-channel.adapter.ts';
import { showStory, startApp, type ScriptedApp } from './ws-channel.scripted-app.ts';

// Errors that Storybook itself reports, and the parameters it sends before a story renders.

let channel: WsStorybookChannel | undefined;

async function selecting(storyId: string) {
  channel = await WsStorybookChannel.listen({
    port: 0,
    connectTimeoutMs: 2000,
    reportGraceMs: 30,
  });
  const app = await startApp(channel);
  const selection = channel.selectStory(storyId, 1000);
  await app.nextMessage();
  return { server: channel, app, selection };
}

afterEach(async () => {
  await channel?.close();
  channel = undefined;
});

const phase = (app: ScriptedApp, storyId: string, newPhase: string): void => {
  app.send('storyRenderPhaseChanged', { storyId, newPhase });
};

describe('WsStorybookChannel when Storybook cannot render a story', () => {
  it('records what a loader or a beforeEach threw', async () => {
    const { app, selection } = await selecting('chat--mine');
    app.send('storyThrewException', { name: 'Error', message: 'loader boom' });
    phase(app, 'chat--mine', 'errored');

    expect(await selection).toEqual({ kind: 'error', message: 'loader boom' });
  });

  it('leaves an exception of another story alone', async () => {
    const { app, selection } = await selecting('chat--mine');
    app.send('storyThrewException', { name: 'Error', message: 'not mine' });
    phase(app, 'button--primary', 'errored');
    showStory(app, 'chat--mine');
    app.send('targus/storyParameters', { storyId: 'chat--mine' });

    expect(await selection).toMatchObject({ kind: 'rendered' });
  });

  it('records what Storybook says is wrong with a story', async () => {
    const { app, selection } = await selecting('chat--mine');
    app.send('storyErrored', { title: 'Expecting a React element', description: 'Got undefined' });
    phase(app, 'chat--mine', 'errored');

    expect(await selection).toEqual({
      kind: 'error',
      message: 'Expecting a React element: Got undefined',
    });
  });

  it('records a story whose file cannot be loaded', async () => {
    const { app, selection } = await selecting('chat--mine');
    app.send('storyMissing', 'button--primary');
    app.send('storyMissing', 'chat--mine');

    expect(await selection).toMatchObject({
      kind: 'error',
      message: expect.stringContaining('Storybook could not load the story') as string,
    });
  });
});

describe('WsStorybookChannel with a play function that outlives its selection', () => {
  it('does not blame the next story for its failure', async () => {
    const { app, selection } = await selecting('chat--mine');
    phase(app, 'chat--mine', 'playing');
    phase(app, 'button--primary', 'errored');
    app.send('playFunctionThrewException', { message: 'boom of the story before' });
    app.send('storyThrewException', { message: 'boom of the story before' });
    phase(app, 'button--primary', 'errored');
    showStory(app, 'chat--mine');
    app.send('targus/storyParameters', { storyId: 'chat--mine' });

    expect(await selection).toMatchObject({ kind: 'rendered' });
  });

  it('keeps "play function" in the message, though Storybook reports the error twice', async () => {
    const { app, selection } = await selecting('chat--mine');
    phase(app, 'chat--mine', 'playing');
    phase(app, 'chat--mine', 'errored');
    app.send('playFunctionThrewException', { message: 'no button' });
    app.send('storyThrewException', { message: 'no button' });
    phase(app, 'chat--mine', 'errored');

    expect(await selection).toEqual({ kind: 'error', message: 'play function: no button' });
  });

  it('waits for the play function of a story that was already on screen', async () => {
    const { server, app, selection } = await selecting('chat--mine');
    phase(app, 'chat--mine', 'playing');
    app.send('targus/storyParameters', { storyId: 'chat--mine' });
    const again = server.selectStory('chat--mine', 1000);
    await app.nextMessage();
    app.send('storyUnchanged', 'chat--mine');
    phase(app, 'chat--mine', 'errored');
    app.send('playFunctionThrewException', { message: 'no button' });

    expect(await again).toEqual({ kind: 'error', message: 'play function: no button' });
    await selection;
  });
});

describe('WsStorybookChannel parameters', () => {
  it('skips a story before it renders, so that it may throw', async () => {
    const { app, selection } = await selecting('chat--mine');
    app.send('storyPrepared', { id: 'chat--mine', parameters: { targus: { skip: true } } });
    app.send('targus/storyError', { storyId: 'chat--mine', message: 'no native module' });

    expect(await selection).toEqual({ kind: 'rendered', parameters: { delay: null, skip: true } });
  });

  it('honours a skip that only the report of the error carries', async () => {
    const { app, selection } = await selecting('chat--mine');
    app.send('storyRendered', 'chat--mine');
    app.send('targus/storyError', {
      storyId: 'chat--mine',
      message: 'no native module',
      targus: { skip: true },
    });

    expect(await selection).toEqual({ kind: 'rendered', parameters: { delay: null, skip: true } });
  });

  it('falls back to parameters.chromatic, from Storybook or from the decorator', async () => {
    const { server, app, selection } = await selecting('chat--mine');
    app.send('storyPrepared', {
      id: 'chat--mine',
      parameters: { targus: '_undefined_', chromatic: { disableSnapshot: true } },
    });
    expect(await selection).toMatchObject({ parameters: { skip: true } });

    const other = server.selectStory('button--primary', 1000);
    await app.nextMessage();
    app.send('storyRendered', 'button--primary');
    app.send('targus/storyParameters', { storyId: 'button--primary', chromatic: { delay: 40 } });
    // The first story's parameters came from `storyPrepared`, which said it has none.
    expect(await other).toMatchObject({ parameters: { delay: null } });

    const last = server.selectStory('late--one', 1000);
    await app.nextMessage();
    app.send('targus/storyParameters', { storyId: 'late--one', chromatic: { delay: 40 } });
    expect(await last).toMatchObject({ parameters: { delay: 40 } });
  });
});

describe('WsStorybookChannel parameters as Storybook sends them', () => {
  it('follows the references Storybook sends for a value two parameters share', async () => {
    const { server, app, selection } = await selecting('chat--mine');
    app.send('storyPrepared', {
      id: 'chat--mine',
      parameters: {
        docs: { sizes: ['ax5'] },
        chromatic: { contentSizes: '_duplicate_["args","0","parameters","docs","sizes"]' },
        targus: '_duplicate_["args","0","parameters","chromatic"]',
      },
    });
    app.send('targus/storyParameters', { storyId: 'chat--mine' });
    expect(await selection).toMatchObject({ parameters: { contentSizes: ['ax5'] } });

    const circular = server.selectStory('late--one', 1000);
    await app.nextMessage();
    app.send('targus/storyParameters', {
      storyId: 'late--one',
      targus: { delay: 40, self: '_duplicate_["args","0","targus"]', odd: '_duplicate_?' },
    });
    expect(await circular).toMatchObject({ parameters: { delay: 40 } });
  });

  it('takes a mode that names a viewport of the Storybook', async () => {
    const { app, selection } = await selecting('chat--mine');
    const phone = { name: 'Phone', styles: { width: '390px', height: '844px' } };
    app.send('storyPrepared', {
      id: 'chat--mine',
      parameters: {
        viewport: { options: { phone } },
        chromatic: { diffThreshold: 0.2, modes: { small: { viewport: 'phone' } } },
      },
    });
    app.send('targus/storyParameters', { storyId: 'chat--mine' });

    expect(await selection).toMatchObject({
      parameters: {
        diffThreshold: 0.2,
        modes: [{ name: 'small', viewport: { width: 390, height: 844 } }],
      },
    });
  });

  it('refuses invalid parameters.chromatic by name', async () => {
    const { app, selection } = await selecting('chat--mine');
    app.send('storyPrepared', { id: 'chat--mine', parameters: { chromatic: { delay: 'long' } } });

    expect(await selection).toMatchObject({
      kind: 'error',
      message: expect.stringContaining('invalid parameters.chromatic') as string,
    });
  });
});
