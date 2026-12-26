import {
  TargusError,
  type ShownStory,
  type StoryIndexEntry,
  type StorybookChannel,
  type StorySelection,
} from '@targus/core';
import type { WebSocket } from 'ws';

import { AppHungError } from '../capture/app-hung-error.ts';
import { formatDuration } from '../duration.ts';
import { AppConnection } from './app-connection.ts';
import { ChannelServer } from './channel-server.ts';

const indexRetryMs = 1000;

/** How long a selection waits after `storyRendered` for a decorator nobody has seen yet. */
export const defaultReportGraceMs = 1000;

/** How often a story is selected before giving up on an app that keeps switching away from it. */
const maxSelections = 3;

/**
 * Pings without an answer that, after a selection timed out, mean the app hangs (ADR 0057): two
 * that each had a whole interval to be answered, and the one just sent, which had no time yet.
 */
const hungAfterPings = 3;

export interface WsStorybookChannelOptions {
  /** Port the app connects to; Storybook RN defaults to 7007. Pass 0 for any free port. */
  readonly port: number;
  /** Address to listen on; without one, only this machine can connect. */
  readonly host?: string | undefined;
  /** How long `getIndex` waits for the app to connect, to answer and to open its first story. */
  readonly connectTimeoutMs: number;
  readonly reportGraceMs?: number;
  /** Where a warning goes; stderr by default. */
  readonly warn?: (line: string) => void;
}

/** A selection's outcome; `replaced` when the app switched to another story by itself. */
type Outcome = StorySelection | Extract<ShownStory, { kind: 'replaced' }>;

interface Wait {
  /** Look again: the app said something, or an app came or went. */
  readonly check: () => void;
  readonly fail: (error: Error) => void;
}

function notConnected(port: number, timeoutMs: number): TargusError {
  return new TargusError(
    'internal',
    `the app did not connect within ${formatDuration(timeoutMs)} on port ${port}: check that ` +
      'it launched, was bundled with EXPO_PUBLIC_TARGUS=true and uses this port, or raise ' +
      '--connect-timeout',
  );
}

function noIndex(timeoutMs: number): TargusError {
  return new TargusError(
    'internal',
    `the app connected but sent no story index within ${formatDuration(timeoutMs)}: check that ` +
      'it boots into on-device Storybook and that nothing else uses this port',
  );
}

function noFirstStory(timeoutMs: number): TargusError {
  return new TargusError(
    'internal',
    `the app connected but opened no story within ${formatDuration(timeoutMs)}: Storybook loads ` +
      'every story file first, so look for one that throws, or raise --connect-timeout',
  );
}

/** Milliseconds left of `timeoutMs`, counted from now. */
function countdown(timeoutMs: number): () => number {
  const started = performance.now();
  return () => Math.max(0, timeoutMs - (performance.now() - started));
}

/**
 * `StorybookChannel` adapter: hosts the websocket server Storybook RN's app connects to when
 * `enableWebsockets` is on, and speaks its `{ type, args }` protocol directly. It does not load
 * `@storybook/react-native`; the protocol is small and the capture spike pinned it down. What
 * the app says is kept by its `StoryTracker`; this class asks it and waits (ADR 0057).
 */
export class WsStorybookChannel implements StorybookChannel {
  decorated = false;
  /** Whether the app answered without a decorator, so later stories need not wait for one. */
  private undecorated = false;
  /** The connected apps, oldest first. The first is the app; the others wait for its place. */
  private readonly apps = new Set<AppConnection>();
  private readonly waits = new Set<Wait>();
  private readonly disconnected: Promise<void>;
  private markDisconnected = (): void => undefined;
  /** The app had connected and is gone. */
  private gone = false;
  private closing = false;
  /** Whether the app has answered since the selected story's `storyRendered`. */
  private isAwake = (): boolean => true;
  private readonly connectTimeoutMs: number;
  private readonly reportGraceMs: number;
  private readonly warn: (line: string) => void;

  private constructor(
    private readonly server: ChannelServer,
    options: WsStorybookChannelOptions,
  ) {
    this.connectTimeoutMs = options.connectTimeoutMs;
    this.reportGraceMs = options.reportGraceMs ?? defaultReportGraceMs;
    this.warn = options.warn ?? ((line) => process.stderr.write(`${line}\n`));
    this.disconnected = new Promise((resolve) => {
      this.markDisconnected = resolve;
    });
    server.onConnection((socket) => {
      this.connect(socket);
    });
  }

  /** Start the server and resolve once it is listening. */
  static async listen(options: WsStorybookChannelOptions): Promise<WsStorybookChannel> {
    return new WsStorybookChannel(await ChannelServer.listen(options.port, options.host), options);
  }

  /** The port the server is bound to (useful when it was started on port 0). */
  get port(): number {
    return this.server.port;
  }

  async getIndex(): Promise<readonly StoryIndexEntry[]> {
    const app = await this.until(() => this.app, this.connectTimeoutMs);
    if (app === undefined) throw notConnected(this.port, this.connectTimeoutMs);
    app.index = undefined;
    // The app may connect before its channel listeners are attached; ask again until it answers.
    const ask = (): void => {
      this.app?.requestIndex();
    };
    ask();
    const retry = setInterval(ask, indexRetryMs);
    const stories = await this.until(() => this.app?.index, this.connectTimeoutMs).finally(() => {
      clearInterval(retry);
    });
    if (stories === undefined) throw noIndex(this.connectTimeoutMs);
    if (stories.length > 0) await this.waitForFirstStory();
    return stories;
  }

  /**
   * Storybook RN emits `storyRendered` before React renders the story, so it is not an answer by
   * itself. An app that runs `withTargus` has to report the story from inside it; until then the
   * screen still shows the story before. For an app without it the answer to a ping stands in.
   */
  async selectStory(storyId: string, timeoutMs: number): Promise<StorySelection> {
    const left = countdown(timeoutMs);
    for (let selections = 1; ; selections += 1) {
      this.app?.select(storyId);
      const outcome = await this.outcome(storyId, left);
      if (outcome === undefined) throw this.unanswered(storyId, timeoutMs);
      if (outcome.kind !== 'replaced') return outcome;
      if (selections === maxSelections) {
        throw new Error(`the app keeps switching to ${outcome.by} by itself`);
      }
    }
  }

  shownStory(storyId: string): ShownStory {
    return this.app?.tracker.shown(storyId) ?? { kind: 'shown' };
  }

  whenDisconnected(): Promise<void> {
    return this.disconnected;
  }

  async close(): Promise<void> {
    this.closing = true;
    for (const wait of [...this.waits]) wait.fail(new Error('channel closed'));
    for (const app of this.apps) app.terminate();
    await this.server.close();
  }

  private get app(): AppConnection | undefined {
    const [first] = this.apps;
    return first;
  }

  private connect(socket: WebSocket): void {
    const app = new AppConnection(socket, {
      onChange: () => {
        this.decorated ||= this.app?.tracker.decorated === true;
        this.checkWaits();
      },
      onClose: () => {
        this.apps.delete(app);
        this.gone = this.apps.size === 0;
        if (this.gone && !this.closing) this.markDisconnected();
        this.checkWaits();
      },
    });
    if (this.apps.size > 0) {
      this.warn(
        `warning: a second app connected to port ${this.port}; it is ignored while the first ` +
          'one is connected',
      );
    }
    this.apps.add(app);
    this.gone = false;
    this.checkWaits();
  }

  /**
   * Wait until the app has opened a story by itself. It answers `RN_GET_INDEX` before that, and
   * the story it then opens would replace one selected in between. It has to load every story
   * first, which takes a large library a while.
   */
  private async waitForFirstStory(): Promise<void> {
    const tracker = () => this.app?.tracker;
    const opened = await this.until(() => tracker()?.opened ?? undefined, this.connectTimeoutMs);
    if (opened === undefined) throw noFirstStory(this.connectTimeoutMs);
    const decorated = () => (tracker()?.decorated === true ? true : undefined);
    const isDone = () =>
      tracker()?.hasSignal(opened) === true || tracker()?.answer(opened) !== undefined;
    await this.until(() => decorated() ?? (isDone() || undefined), this.connectTimeoutMs);
    await this.until(decorated, this.reportGraceMs);
  }

  /** What came of selecting `storyId`, or undefined when the time ran out first. */
  private async outcome(storyId: string, left: () => number): Promise<Outcome | undefined> {
    const isRendered = () => this.app?.tracker.hasSignal(storyId) === true || undefined;
    this.isAwake = () => true;
    const first = await this.until(() => this.settled(storyId) ?? isRendered(), left());
    if (first !== true) return this.settled(storyId) ?? first;
    this.isAwake = this.app?.ping() ?? this.isAwake;
    return this.decorated
      ? this.until(() => this.settled(storyId), left())
      : this.outcomeWithoutDecorator(storyId, left);
  }

  /**
   * The outcome of a rendered story in an app that has not shown a decorator: wait a moment for
   * one, then until React has had its turn. A decorator that shows up after all has to report.
   */
  private async outcomeWithoutDecorator(
    storyId: string,
    left: () => number,
  ): Promise<Outcome | undefined> {
    const settled = () => this.settled(storyId);
    if (!this.undecorated) {
      const reported = await this.until(settled, Math.min(this.reportGraceMs, left()));
      if (reported !== undefined) return reported;
    }
    const awake = await this.until(() => settled() ?? (this.isAwake() || undefined), left());
    if (awake !== true) return awake;
    if (this.decorated) return this.until(settled, left());
    this.undecorated = true;
    return this.app?.tracker.renderedStory(storyId);
  }

  private settled(storyId: string): Outcome | undefined {
    const by = this.app?.tracker.replacement() ?? null;
    return by === null ? this.app?.tracker.answer(storyId) : { kind: 'replaced', by };
  }

  /** Why a selection ran out of time; an app that has gone silent ends the capture. */
  private unanswered(storyId: string, timeoutMs: number): Error {
    const { app } = this;
    if (app !== undefined && app.silentPings >= hungAfterPings) {
      return new AppHungError(app.heardDuring ?? storyId);
    }
    if (app?.tracker.hasSignal(storyId) !== true) {
      return new Error(`timeout after ${timeoutMs}ms waiting for storyRendered ${storyId}`);
    }
    if (!this.isAwake()) {
      return new Error(`timeout after ${timeoutMs}ms: the app is still rendering ${storyId}`);
    }
    return new Error(
      `timeout after ${timeoutMs}ms: ${storyId} never mounted inside withTargus. A decorator ` +
        'outside it may have thrown or still be loading (fonts, translations): put withTargus ' +
        'last in `decorators`, so that it reports the error',
    );
  }

  private checkWaits(): void {
    for (const wait of [...this.waits]) wait.check();
  }

  /**
   * Resolve with the first value `probe` finds, now or after a later event, or with undefined
   * when the time runs out. An app that is gone has answered nothing: the wait then stays open
   * for the crash watch (ADR 0021) to end the run, and `close` rejects it.
   */
  private until<T>(probe: () => T | undefined, timeoutMs: number): Promise<T | undefined> {
    const now = probe();
    if (now !== undefined) return Promise.resolve(now);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.gone) return;
        this.waits.delete(wait);
        resolve(undefined);
      }, timeoutMs);
      const settle = (): void => {
        clearTimeout(timer);
        this.waits.delete(wait);
      };
      const wait: Wait = {
        check: () => {
          const value = probe();
          if (value === undefined) return;
          settle();
          resolve(value);
        },
        fail: (error) => {
          settle();
          reject(error);
        },
      };
      this.waits.add(wait);
    });
  }
}
