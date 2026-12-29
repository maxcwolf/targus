import { afterEach, describe, expect, it } from 'vitest';

import { WsStorybookChannel } from './ws-channel.adapter.ts';
import {
  connectApp,
  index,
  showStory,
  startApp,
  type ScriptedApp,
} from './ws-channel.scripted-app.ts';

// An app on Android does not know that it is captured until the CLI says so (ADR 0072).

let channel: WsStorybookChannel | undefined;

async function listen(): Promise<WsStorybookChannel> {
  channel = await WsStorybookChannel.listen({ port: 0, connectTimeoutMs: 2000, reportGraceMs: 50 });
  return channel;
}

afterEach(async () => {
  await channel?.close();
  channel = undefined;
});

const first = 'button--primary';

/** Start an app whose `withTargus` learns of the capture from the CLI; answers what it was asked. */
async function startTold(server: WsStorybookChannel, plays = false): Promise<string[]> {
  const log: string[] = [];
  const app: ScriptedApp = await connectApp(server.port, () => {
    log.push('capture');
    app.send('targus/ready', {});
  });
  const report = (): void => {
    app.send('targus/storyParameters', { storyId: first });
  };
  const play = (): void => {
    if (plays) app.send('storyRenderPhaseChanged', { storyId: first, newPhase: 'playing' });
  };
  const answer = async (): Promise<void> => {
    const { type, args } = await app.nextMessage();
    log.push(`${type} ${JSON.stringify(args)}`);
    if (type === 'RN_GET_INDEX') {
      app.send('RN_GET_INDEX_RESPONSE', { index });
      app.send('storySpecified', { storyId: first });
      showStory(app, first);
      play();
      report();
      app.send('storyRendered', first);
    }
    if (type === 'updateGlobals') report();
    if (type === 'forceRemount') play();
    if (type !== 'RN_GET_INDEX') app.send('storyRendered', first);
    void answer();
  };
  void answer();
  await server.getIndex();
  return log.slice(1);
}

describe('WsStorybookChannel and an app that does not know of the capture', () => {
  it('tells it, and has the story drawn again that it opened before', async () => {
    const server = await listen();

    expect(await startTold(server)).toEqual(['capture', 'updateGlobals [{"globals":{}}]']);
    expect(server.shownStory(first)).toEqual({ kind: 'shown' });
  });

  it('runs the play function of that story again', async () => {
    expect(await startTold(await listen(), true)).toEqual([
      'capture',
      'updateGlobals [{"globals":{}}]',
      `forceRemount [{"storyId":"${first}","keepsMount":true}]`,
    ]);
  });

  it('goes on at once with an older withTargus, which does not answer', async () => {
    const server = await listen();
    const app = await startApp(server);

    const next = app.nextMessage().then(({ type }) => type);
    const quiet = new Promise((resolve) => setTimeout(resolve, 30, 'quiet'));

    expect(await Promise.race([next, quiet])).toBe('quiet');
  });

  it('does not tell an app that has said it is ready', async () => {
    const server = await listen();
    let isTold = false;
    const app = await connectApp(server.port, () => {
      isTold = true;
    });
    const indexed = server.getIndex();
    await app.nextMessage();
    app.send('RN_GET_INDEX_RESPONSE', { index });
    app.send('storySpecified', { storyId: first });
    showStory(app, first);
    app.send('targus/ready', {});
    app.send('targus/storyParameters', { storyId: first });
    await indexed;

    expect(isTold).toBe(false);
  });
});
