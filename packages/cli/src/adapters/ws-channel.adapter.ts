import type {
  CaptureMode,
  FollowedSettings,
  FollowOutcome,
  ShownStory,
  StoryIndexEntry,
  StorybookChannel,
  StorySelection,
  Surface,
  SurfaceRequest,
} from '@targus/core';
import type { WebSocket } from 'ws';

import { AppConnection } from './app-connection.ts';
import { noFirstStory, noIndex, notConnected, unanswered, undeclared } from './channel-errors.ts';
import {
  defaultReportGraceMs,
  type ChannelTimeouts,
  type WsStorybookChannelOptions,
} from './channel-options.ts';
import { ChannelServer, type ChannelConnections } from './channel-server.ts';
import { Departure } from './departure.ts';
import { SettingsFollower } from './settings-follower.ts';
import { StoryRedraw } from './story-redraw.ts';
import { surfaceAnswer } from './surface-answer.ts';
import { tellOfCapture } from './tell-of-capture.ts';
import { untilInFront } from './until-in-front.ts';
import { countdown, Waits } from './waits.ts';

const indexRetryMs = 1000;

/** How often a story is selected before giving up on an app that keeps switching away from it. */
const maxSelections = 3;

/** How long Storybook gets to redraw, in other globals, a story that is on its way out. */
const redrawTimeoutMs = 2000;

/**
 * How many times `reportGraceMs` a decorator that is known to be there gets to answer. Longer than
 * it waits for a story's images.
 */
const decoratorGraces = 6;

/** A selection's outcome; `replaced` when the app switched to another story by itself. */
type Outcome = StorySelection | Extract<ShownStory, { kind: 'replaced' }>;

/**
 * `StorybookChannel` adapter: hosts the websocket server Storybook RN's app connects to when
 * `enableWebsockets` is on, and speaks its `{ type, args }` protocol directly. It does not load
 * `@storybook/react-native`; the protocol is small and the capture spike pinned it down. What
 * the app says is kept by its `StoryTracker`; this class asks it and waits (ADR 0057).
 */
export class WsStorybookChannel implements StorybookChannel {
  readonly supportsModes = true;
  decorated = false;
  /** Whether the app answered without a decorator, so later stories need not wait for one. */
  private undecorated = false;
  /** The connected apps, oldest first. The first is the app; the others wait for its place. */
  private readonly apps = new Set<AppConnection>();
  private readonly waits = new Waits(() => this.departure.isGone);
  private readonly redraw: StoryRedraw;
  private readonly follower: SettingsFollower;
  private readonly departure = new Departure();
  private closing = false;
  /** The app is being started again on purpose. */
  private relaunching = false;
  /** Whether the app has answered since the selected story's `storyRendered`. */
  private isAwake = (): boolean => true;
  private readonly connectTimeoutMs: number;
  private readonly reportGraceMs: number;
  private readonly warn: (line: string) => void;

  private constructor(
    private readonly server: ChannelConnections,
    private readonly options: ChannelTimeouts,
  ) {
    this.connectTimeoutMs = options.connectTimeoutMs;
    this.reportGraceMs = options.reportGraceMs ?? defaultReportGraceMs;
    this.warn = options.warn ?? ((line) => process.stderr.write(`${line}\n`));
    const graceMs = decoratorGraces * this.reportGraceMs;
    this.redraw = new StoryRedraw(this.waits, graceMs);
    const follow = { graceMs, fadeMs: options.fadeMs, warn: this.warn };
    this.follower = new SettingsFollower(this.waits, this.redraw, follow);
    server.onConnection((socket) => {
      this.connect(socket);
    });
  }

  /** Start the server and resolve once it is listening. */
  static async listen(options: WsStorybookChannelOptions): Promise<WsStorybookChannel> {
    return new WsStorybookChannel(await ChannelServer.listen(options.port, options.host), options);
  }

  /** Speak to the app that `connections` hands over, such as one simulator's on a shared port. */
  static on(connections: ChannelConnections, options: ChannelTimeouts): WsStorybookChannel {
    return new WsStorybookChannel(connections, options);
  }

  /** The port the server is bound to (useful when it was started on port 0). */
  get port(): number {
    return this.server.port;
  }

  async getIndex(): Promise<readonly StoryIndexEntry[]> {
    const app = await this.waits.until(() => this.app, this.connectTimeoutMs);
    if (app === undefined) throw notConnected(this.server, this.connectTimeoutMs);
    app.index = undefined;
    // The app may connect before its channel listeners are attached; ask again until it answers.
    const ask = (): void => {
      this.app?.requestIndex();
    };
    ask();
    const retry = setInterval(ask, indexRetryMs);
    const stories = await this.waits
      .until(() => this.app?.index, this.connectTimeoutMs)
      .finally(() => {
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
  async selectStory(
    storyId: string,
    timeoutMs: number,
    mode?: CaptureMode,
  ): Promise<StorySelection> {
    const left = countdown(timeoutMs);
    const isRedrawn = await this.applyGlobals(mode?.globals ?? {}, left);
    if (isRedrawn === undefined) throw await this.unanswered(storyId, timeoutMs);
    if (mode !== undefined) return this.selectInMode(storyId, mode, isRedrawn, timeoutMs, left);
    const selection = await this.select(storyId, timeoutMs, left);
    await this.follower.settle(this.app, left);
    const parameters = this.app?.tracker.parametersOf(storyId);
    if (parameters?.modes === undefined) return selection;
    // A story with modes is captured in each of them, so what it does without one is no matter, but
    // for a dialog: the app may still be about to say that it opened one.
    const isAwake = this.app?.ping();
    await this.waits.until(() => isAwake?.() !== false || undefined, left());
    return { kind: 'rendered', parameters };
  }

  /** Select `storyId` once the globals of `mode` are in force, unless it is on screen already. */
  private async selectInMode(
    storyId: string,
    mode: CaptureMode,
    isRedrawn: boolean,
    timeoutMs: number,
    left: () => number,
  ): Promise<StorySelection> {
    const { app } = this;
    if (app === undefined) return this.select(storyId, timeoutMs, left);
    const refused = app.globals.update(mode.globals);
    if (refused !== null) return { kind: 'error', message: undeclared(mode, refused) };
    const isOnScreen = app.tracker.onScreen === storyId;
    if (!app.shows(storyId) || (!isRedrawn && app.showsFailed(storyId))) {
      const selection = await this.select(storyId, timeoutMs, left);
      if (!isOnScreen) return selection;
    }
    if (isRedrawn && !(await this.redraw.drawn(app, storyId, left))) {
      throw await this.unanswered(storyId, timeoutMs);
    }
    await this.follower.settle(app, left);
    return app.tracker.outcomeOf(storyId);
  }

  private async select(
    storyId: string,
    timeoutMs: number,
    left: () => number,
  ): Promise<StorySelection> {
    for (let selections = 1; ; selections += 1) {
      this.begin(storyId);
      const outcome = await this.outcome(storyId, left);
      if (outcome === undefined) throw await this.unanswered(storyId, timeoutMs);
      // The app may have said only now that it can tell: a decorator that loads something is late.
      await untilInFront(() => this.app, this.waits, this.connectTimeoutMs);
      if (outcome.kind !== 'replaced') return outcome;
      if (selections === maxSelections) {
        throw new Error(`the app keeps switching to ${outcome.by} by itself`);
      }
    }
  }

  /**
   * Storybook does nothing when it is asked for the story it shows, so one that has failed there is
   * remounted: what failed at one text size may well work at the next. So is one that was taken down.
   * An older `withTargus` would not try again.
   */
  private begin(storyId: string): void {
    const { app } = this;
    const isGone = app?.isTakenDown === true && app.tracker.onScreen === storyId;
    if (app?.supportsCapture === true && (isGone || app.showsFailed(storyId))) app.replay(storyId);
    else app?.select(storyId);
  }

  shownStory(storyId: string): ShownStory {
    return this.app?.tracker.shown(storyId) ?? { kind: 'shown' };
  }

  missingImages(storyId: string): number {
    return this.app?.tracker.missingImages(storyId) ?? 0;
  }

  ownAppearance(): string | null {
    return this.app?.ownAppearance ?? null;
  }

  describeStory(storyId: string) {
    return Promise.resolve(this.app?.tracker.description(storyId) ?? null);
  }

  /** Asks the app, which knows its own spinners. One with an older `withTargus` cannot say. */
  async isAnimating(): Promise<boolean> {
    const { app } = this;
    if (app?.supportsCapture !== true) return false;
    app.askAnimating();
    const graceMs = decoratorGraces * this.reportGraceMs;
    return (await this.waits.until(() => app.animating, graceMs)) ?? false;
  }

  surface(storyId: string, request: SurfaceRequest): Promise<Surface> {
    return surfaceAnswer(this.app, this.waits, storyId, request);
  }

  followSettings(
    change: () => Promise<void>,
    wanted: FollowedSettings,
    timeoutMs: number,
  ): Promise<FollowOutcome> {
    return this.follower.follow(this.app, change, wanted, timeoutMs);
  }

  takeDownStory(): void {
    if (this.app?.supportsCapture === true) this.app.takeDown();
  }

  get dialogOpened(): boolean {
    return this.app?.dialogOpened === true;
  }

  async relaunch(launch: () => Promise<void>): Promise<void> {
    this.relaunching = true;
    this.departure.startAnew();
    try {
      for (const app of this.apps) app.terminate();
      this.apps.clear();
      await launch();
      await this.getIndex();
    } finally {
      this.relaunching = false;
    }
  }

  whenDisconnected(): Promise<void> {
    return this.departure.announced;
  }

  async close(): Promise<void> {
    this.closing = true;
    this.waits.close();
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
        this.decorated ||= this.app?.decorated === true;
        this.waits.check();
      },
      onClose: () => {
        this.apps.delete(app);
        if (this.apps.size === 0 && !this.relaunching) this.departure.leave(this.closing);
        this.waits.check();
      },
    });
    if (this.apps.size > 0) {
      this.warn(
        `warning: a second app connected to port ${this.port}; it is ignored while the first ` +
          'one is connected',
      );
    }
    this.apps.add(app);
    this.departure.isGone = false;
    this.waits.check();
  }

  /**
   * Wait until the app has opened a story by itself. It answers `RN_GET_INDEX` before that, and
   * the story it then opens would replace one selected in between. It has to load every story
   * first, which takes a large library a while. On a busy machine it may be done before the device
   * has brought it to the front, and a picture would show the home screen.
   */
  private async waitForFirstStory(): Promise<void> {
    const { waits, connectTimeoutMs } = this;
    const tracker = () => this.app?.tracker;
    const opened = await waits.until(() => tracker()?.opened ?? undefined, connectTimeoutMs);
    if (opened === undefined) throw noFirstStory(connectTimeoutMs);
    const decorated = () => this.app?.decorated === true || undefined;
    const isDone = () =>
      tracker()?.hasSignal(opened) === true || tracker()?.answer(opened) !== undefined;
    await waits.until(() => decorated() ?? (isDone() || undefined), connectTimeoutMs);
    // An app that was started again is known to run it, and has to be heard before it is told more.
    const graces = this.decorated ? decoratorGraces : 1;
    await waits.until(decorated, graces * this.reportGraceMs);
    const told = await tellOfCapture(this.app, waits, connectTimeoutMs);
    await untilInFront(() => this.app, waits, connectTimeoutMs);
    if (told !== null) await this.redraw.drawn(told, opened, countdown(connectTimeoutMs));
  }

  /**
   * Have `wanted` in force on top of the project's own globals, whatever the last mode or a story
   * has changed. Answers whether anything had to change, and so whether the story on screen, which
   * is waited for, was drawn again; undefined when the app did not get to it in time.
   */
  private async applyGlobals(
    wanted: CaptureMode['globals'],
    left: () => number,
  ): Promise<boolean | undefined> {
    const { app } = this;
    const update = app?.globals.update(wanted) ?? null;
    if (app === undefined || update === null) return false;
    const { onScreen } = app.tracker;
    app.updateGlobals(update);
    // Storybook says at once what it made of them, so before it answers a later ping.
    this.isAwake = app.ping();
    const isApplied = () => app.globals.update(wanted) === null;
    const isHandled = () => isApplied() || this.isAwake() || undefined;
    if ((await this.waits.until(isHandled, left())) === undefined) return undefined;
    if (!isApplied()) return false;
    if (onScreen === null) return true;
    const isRendered = () => app.tracker.isRendered(onScreen) || undefined;
    await this.waits.until(isRendered, Math.min(left(), redrawTimeoutMs));
    return true;
  }

  /** What came of selecting `storyId`, or undefined when the time ran out first. */
  private async outcome(storyId: string, left: () => number): Promise<Outcome | undefined> {
    const isRendered = () => this.app?.tracker.hasSignal(storyId) === true || undefined;
    this.isAwake = () => true;
    const first = await this.waits.until(() => this.settled(storyId) ?? isRendered(), left());
    if (first !== true) return this.settled(storyId) ?? first;
    this.isAwake = this.app?.ping() ?? this.isAwake;
    return this.decorated
      ? this.waits.until(() => this.settled(storyId), left())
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
      const reported = await this.waits.until(settled, Math.min(this.reportGraceMs, left()));
      if (reported !== undefined) return reported;
    }
    const awake = await this.waits.until(() => settled() ?? (this.isAwake() || undefined), left());
    if (awake !== true) return awake;
    if (this.decorated) return this.waits.until(settled, left());
    this.undecorated = true;
    return this.app?.tracker.renderedStory(storyId);
  }

  private settled(storyId: string): Outcome | undefined {
    const by = this.app?.tracker.replacement() ?? null;
    return by === null ? this.app?.tracker.answer(storyId) : { kind: 'replaced', by };
  }

  /** Why a selection ran out of time, once the app has been asked whether it hangs. */
  private unanswered(storyId: string, timeoutMs: number): Promise<Error> {
    const { app, waits, options } = this;
    return unanswered(app, waits, { ...options, storyId, timeoutMs, isAwake: this.isAwake() });
  }
}
