import type { FollowedSettings } from '@targus/core';

import type { AppConnection } from './app-connection.ts';
import { countdown, type Waits } from './waits.ts';

/** An app that answers a ping within this long had nothing else to do. */
const promptMs = 1000;

export interface SettingsFollowerOptions {
  /** How long an idle app gets to draw a change before it counts as one that does not follow. */
  readonly graceMs: number;
  readonly warn: (line: string) => void;
}

const fixedAppearance = (kept: string): string =>
  `warning: the app stays in ${kept} mode whatever the simulator is set to, so captures in the ` +
  `other one show it in ${kept} mode too: set "userInterfaceStyle": "automatic" in the Expo ` +
  'app.json, or remove UIUserInterfaceStyle from Info.plist, and build the app again';

const fixedSize =
  'warning: the app does not say that it follows the text size of the simulator, so captures at ' +
  'other sizes may show the usual one';

/**
 * Changes the device's settings under a running app, and waits for the app to have drawn them
 * (ADR 0065). `withTargus` says what it has drawn the story in each time it has.
 */
export class SettingsFollower {
  /** The appearance an app has kept through a change; null while it follows. */
  private keptAppearance: string | null = null;
  private keepsSize = false;

  constructor(
    private readonly waits: Waits,
    private readonly options: SettingsFollowerOptions,
  ) {}

  /** Answers false when the app was still drawing after `timeoutMs`. */
  async follow(
    app: AppConnection | undefined,
    change: () => Promise<void>,
    wanted: FollowedSettings,
    timeoutMs: number,
  ): Promise<boolean> {
    const before = app?.drawn;
    await change();
    if (app === undefined) return true;
    if (before === undefined || before.appearance === null || before.fontScale === null) {
      // An older `withTargus`, or none, cannot tell: all it gets is its turn.
      const isAwake = app.ping();
      return (await this.waits.until(() => isAwake() || undefined, timeoutMs)) === true;
    }
    const isDrawn = () => this.isDrawn(app, before.fontScale, wanted) || undefined;
    if (!(await this.untilDrawnOrIdle(app, isDrawn, timeoutMs))) return false;
    if (isDrawn() === undefined) this.giveUp(app, wanted);
    return true;
  }

  private isDrawn(app: AppConnection, fontScale: number | null, wanted: FollowedSettings): boolean {
    const { drawn } = app;
    if (drawn?.appearance !== this.keptAppearance) this.keptAppearance = null;
    if (drawn?.appearance !== wanted.appearance && this.keptAppearance === null) return false;
    return !wanted.isOtherSize || this.keepsSize || drawn?.fontScale !== fontScale;
  }

  /**
   * Wait until it is drawn, or the app has had nothing to do for so long that it never will be: two
   * changes are drawn one after the other, and a slow story keeps the app busy with each. False
   * when the time ran out before either.
   */
  private async untilDrawnOrIdle(
    app: AppConnection,
    isDrawn: () => true | undefined,
    timeoutMs: number,
  ): Promise<boolean> {
    const left = countdown(timeoutMs);
    const graceMs = Math.min(this.options.graceMs, timeoutMs / 2);
    while (left() > 0) {
      if ((await this.waits.until(isDrawn, Math.min(graceMs, left()))) === true) return true;
      const isAwake = app.ping();
      const isIdle = () => isDrawn() ?? (isAwake() || undefined);
      if ((await this.waits.until(isIdle, Math.min(promptMs, left()))) === true) return true;
    }
    return false;
  }

  /** Say what the app does not follow, and do not wait for it again. */
  private giveUp({ drawn }: AppConnection, { appearance }: FollowedSettings): void {
    const kept = drawn?.appearance ?? null;
    if (kept !== appearance && this.keptAppearance === null) {
      this.keptAppearance = kept;
      if (kept !== null) this.options.warn(fixedAppearance(kept));
      return;
    }
    this.keepsSize = true;
    this.options.warn(fixedSize);
  }
}
