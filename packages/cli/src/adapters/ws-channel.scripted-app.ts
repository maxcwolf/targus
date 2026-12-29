import { WebSocket } from 'ws';

import type { WsStorybookChannel } from './ws-channel.adapter.ts';

interface AppMessage {
  readonly type: string;
  readonly args: readonly unknown[];
}

/**
 * Test-only: a real ws client playing the Storybook RN app. It answers pings, as Storybook does,
 * until `hang()`; `nextMessage` leaves them out. It leaves out, too, that a capture has started, which
 * an older `withTargus` does not know: `onCapture` hears of it.
 */
export async function connectApp(port: number, onCapture: () => void = () => undefined) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`);
  // Messages not yet taken by nextMessage(); the server may speak before the test listens.
  const unread: AppMessage[] = [];
  const waiters: ((message: AppMessage) => void)[] = [];
  let hangs = false;
  let unanswered = 0;
  socket.on('message', (data: Buffer) => {
    const message = JSON.parse(data.toString('utf8')) as AppMessage;
    if (message.type === 'ping') {
      // After what the test does with the messages before it: Storybook takes them one at a time.
      setImmediate(() => {
        if (hangs) unanswered += 1;
        else socket.send(JSON.stringify({ type: 'pong' }));
      });
      return;
    }
    if (message.type === 'targus/capture') {
      onCapture();
      return;
    }
    const waiter = waiters.shift();
    if (waiter) waiter(message);
    else unread.push(message);
  });
  await new Promise<void>((resolve, reject) => {
    socket.once('open', () => {
      resolve();
    });
    socket.once('error', reject);
  });
  return {
    socket,
    /** From now on the app's JavaScript is stuck: it answers nothing. */
    hang: () => {
      hangs = true;
    },
    /** It was only busy: it gets to what it was asked meanwhile. */
    wake: () => {
      hangs = false;
      for (; unanswered > 0; unanswered -= 1) socket.send(JSON.stringify({ type: 'pong' }));
    },
    nextMessage: () =>
      new Promise<AppMessage>((resolve) => {
        const message = unread.shift();
        if (message) resolve(message);
        else waiters.push(resolve);
      }),
    send: (type: string, ...args: unknown[]) => {
      socket.send(JSON.stringify({ type, args }));
    },
  };
}

/** A story index as Storybook RN's `RN_GET_INDEX_RESPONSE` carries it. */
export const index = {
  v: 5,
  entries: {
    'button--primary': {
      ...{ type: 'story', id: 'button--primary', title: 'Button', name: 'Primary' },
      importPath: './src/Button.stories.tsx',
    },
    'button--docs': { type: 'docs', id: 'button--docs', title: 'Button', name: 'Docs' },
    'chat--mine': { type: 'story', id: 'chat--mine', title: 'Chat', name: 'Mine', tags: [] },
  },
};

export type ScriptedApp = Awaited<ReturnType<typeof connectApp>>;

/** What Storybook RN sends when it switches to `storyId`, up to and including `storyRendered`. */
export function showStory(app: ScriptedApp, storyId: string, targus?: unknown): void {
  app.send('currentStoryWasSet', { storyId, viewMode: 'story' });
  app.send('storyPrepared', { id: storyId, parameters: { targus } });
  app.send('storyRendered', storyId);
}

/**
 * Connect an app that runs `withTargus` and play its start-up: it sends its index and opens
 * `storyId` by itself. Resolves once the channel has seen all of it.
 */
export async function startApp(
  server: WsStorybookChannel,
  storyId = 'button--primary',
  targus?: unknown,
): Promise<ScriptedApp> {
  const app = await connectApp(server.port);
  const indexed = server.getIndex();
  await app.nextMessage();
  app.send('RN_GET_INDEX_RESPONSE', { index });
  app.send('storySpecified', { storyId, viewMode: 'story' });
  showStory(app, storyId, targus);
  app.send('targus/storyParameters', { storyId, targus });
  await indexed;
  return app;
}

/**
 * Resolves once the channel has read everything `app` has sent so far: frames on one socket stay in
 * order, so it has read them all when it has the answer to a question that came after them.
 */
export async function allRead(server: WsStorybookChannel, app: ScriptedApp): Promise<void> {
  const asked = server.getIndex();
  await app.nextMessage();
  app.send('RN_GET_INDEX_RESPONSE', { index });
  await asked;
}
