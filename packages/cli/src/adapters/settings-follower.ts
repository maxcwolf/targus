import type {
  Appearance,
  DrawnSettingsPayload,
  FollowedSettings,
  FollowOutcome,
} from '@targus/core';

import type { AppConnection } from './app-connection.ts';
import { defaultFadeMs } from './channel-options.ts';
import type { StoryRedraw } from './story-redraw.ts';
import { countdown, type Waits } from './waits.ts';

/** An app that answers a ping within this long had nothing else to do. */
const promptMs = 1000;

/** An app that has followed before does so at once, so it is given up on this much sooner. */
const sooner = 3;

export interface SettingsFollowerOptions {
  /** How long an idle app gets to draw a change before it counts as one that does not follow. */
  readonly graceMs: number;
  /** How long iOS takes to fade the app from one appearance into the other. */
  readonly fadeMs?: number | undefined;
  readonly warn: (line: string) => void;
}

const fixedAppearance = (kept: string): string =>
  `warning: the app stays in ${kept} mode whatever the simulator is set to, so captures in the ` +
  `other one show it in ${kept} mode too: set "userInterfaceStyle": "automatic" in the Expo ` +
  'app.json, or remove UIUserInterfaceStyle from Info.plist, and build the app again. If it is set ' +
  'so already, look for a call of Appearance.setColorScheme';

const fixedSize =
  'warning: the app does not say that it follows the text size of the simulator, so captures at ' +
  'other sizes may show the usual one';

/**
 * Whether the app went to another appearance than `before` by itself. A fixed app changes too when a
 * story sets another one, and when it is done with that.
 */
const hasChanged = (before: DrawnSettingsPayload, app: AppConnection): boolean =>
  !app.isStoryAppearance && app.drawn?.appearance !== before.appearance;

/**
 * Changes the device's settings under a running app, and waits for the app to have drawn them
 * (ADR 0065). `withTargus` says what it has drawn the story in each time it has.
 */
export class SettingsFollower {
  /** What the device was last set to; null before the first change. */
  private appearance: Appearance | null = null;
  /** The appearance an app has kept through a change; null while it follows. */
  private keptAppearance: string | null = null;
  /** The appearances that the app was said to keep. */
  private readonly warnedOf = new Set<string>();
  /** Whether the app has gone from one appearance to the other, so that it can. */
  private hasFollowed = false;
  private keepsSize = false;

  constructor(
    private readonly waits: Waits,
    private readonly redraw: StoryRedraw,
    private readonly options: SettingsFollowerOptions,
  ) {}

  /** Answers `late` when the app was still drawing after `timeoutMs`. */
  async follow(
    app: AppConnection | undefined,
    change: () => Promise<void>,
    wanted: FollowedSettings,
    timeoutMs: number,
  ): Promise<FollowOutcome> {
    this.appearance = wanted.appearance;
    if (app === undefined) {
      await change();
      return 'drawn';
    }
    const { drawn: before, isStoryAppearance: wasOfStory } = app;
    const { remounts } = app.tracker;
    await change();
    if (before === undefined || before.appearance === null || before.fontScale === null) {
      return this.takeTurn(app, timeoutMs);
    }
    const isDrawn = () => this.isDrawn(app, before.fontScale, wanted) || undefined;
    const isRemounted = () => app.tracker.remounts !== remounts;
    if (!(await this.isDone(app, isDrawn, isRemounted, timeoutMs))) return 'late';
    if (isDrawn() === undefined) return this.giveUp(app);
    if (!wasOfStory) this.hasFollowed ||= hasChanged(before, app);
    await this.faded(app);
    return 'drawn';
  }

  /** Wait until the app has drawn the change, or will not. False when the time ran out before that. */
  private async isDone(
    app: AppConnection,
    isDrawn: () => true | undefined,
    isRemounted: () => boolean,
    timeoutMs: number,
  ): Promise<boolean> {
    const left = countdown(timeoutMs);
    if (!(await this.untilDrawnOrIdle(app, isDrawn, left))) return false;
    if (!this.isInAppearance(app)) return this.followAnew(app, isDrawn, countdown(timeoutMs));
    // The app has mounted the story anew for the text size, which runs no play function.
    return !isRemounted() || this.redraw.drawn(app, app.tracker.onScreen, left);
  }

  /** An older `withTargus`, or none, cannot tell what it has drawn: all it gets is its turn. */
  private async takeTurn(app: AppConnection, timeoutMs: number): Promise<FollowOutcome> {
    const isAwake = app.ping();
    const answered = await this.waits.until(() => isAwake() || undefined, timeoutMs);
    return answered === true ? 'drawn' : 'late';
  }

  /**
   * Wait until a story that was just selected is drawn in what the device is set to: the app may
   * still be on its way back from an appearance that the story before had set.
   */
  async settle(app: AppConnection | undefined, left: () => number): Promise<void> {
    if (app === undefined) return;
    const isInAppearance = () => this.isInAppearance(app) || undefined;
    const isInTime = await this.waits.until(isInAppearance, Math.min(this.options.graceMs, left()));
    if (isInTime !== true) this.keep(app);
    await this.faded(app);
  }

  /** The last of the fade is too faint to tell two screenshots apart, and would stay in the picture. */
  private async faded(app: AppConnection): Promise<void> {
    const { fadeMs = defaultFadeMs } = this.options;
    const left = app.appearanceSince + fadeMs - performance.now();
    if (left > 0) await this.waits.until(() => undefined, left);
  }

  /**
   * iOS does not tell an app of a new appearance while a full-screen Modal covers it. Mounting the
   * story anew takes the Modal down for a moment, and the app then hears of it. Not one with a native
   * dialog, which would open a second time, nor one that is gone. False when the time ran out.
   */
  private async followAnew(
    app: AppConnection,
    isDrawn: () => true | undefined,
    left: () => number,
  ): Promise<boolean> {
    if (app.dialogOpened || app.isTakenDown) return true;
    if (!(await this.redraw.replay(app, app.tracker.onScreen, left))) return false;
    return this.untilDrawnOrIdle(app, isDrawn, left);
  }

  private isDrawn(app: AppConnection, fontScale: number | null, wanted: FollowedSettings): boolean {
    if (!this.isInAppearance(app)) return false;
    return !wanted.isOtherSize || this.keepsSize || app.drawn?.fontScale !== fontScale;
  }

  /** Whether the app is in the device's appearance, or in one it or its story keeps to. */
  private isInAppearance({ drawn }: AppConnection): boolean {
    if (drawn === undefined || this.appearance === null || drawn.ownAppearance === true)
      return true;
    if (drawn.appearance !== this.keptAppearance) this.keptAppearance = null;
    return [null, this.appearance, this.keptAppearance].includes(drawn.appearance);
  }

  /**
   * Wait until it is drawn, or the app has had nothing to do for so long that it never will be: two
   * changes are drawn one after the other, and a slow story keeps the app busy with each. False
   * when the time ran out before either.
   */
  private async untilDrawnOrIdle(
    app: AppConnection,
    isDrawn: () => true | undefined,
    left: () => number,
  ): Promise<boolean> {
    const mostMs = this.options.graceMs / (this.hasFollowed ? sooner : 1);
    const graceMs = Math.min(mostMs, left() / 2);
    while (left() > 0) {
      if ((await this.waits.until(isDrawn, Math.min(graceMs, left()))) === true) return true;
      const isAwake = app.ping();
      const isIdle = () => isDrawn() ?? (isAwake() || undefined);
      if ((await this.waits.until(isIdle, Math.min(promptMs, left()))) === true) return true;
    }
    return false;
  }

  /** Say what the app does not follow, and do not wait for it again. */
  private giveUp(app: AppConnection): FollowOutcome {
    if (!this.isInAppearance(app)) {
      if (this.hasFollowed) return 'kept';
      this.keep(app);
      return 'drawn';
    }
    this.keepsSize = true;
    this.options.warn(fixedSize);
    return 'drawn';
  }

  private keep({ drawn }: AppConnection): void {
    this.keptAppearance = drawn?.appearance ?? null;
    if (this.keptAppearance === null || this.warnedOf.has(this.keptAppearance)) return;
    this.warnedOf.add(this.keptAppearance);
    this.options.warn(fixedAppearance(this.keptAppearance));
  }
}
