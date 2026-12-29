import { TargusError } from '@targus/core';

import { AppHungError } from './app-hung-error.ts';
import { AppExitedError, whileAppRuns, type AppWatchInput } from './app-watch.ts';

/** How many stories in a row may end the app before the capture does: it is not the stories then. */
const maxEndedInARow = 3;

/** What a story did that ended the app twice, or stopped its JavaScript. */
export class StoryEndedAppError extends Error {
  override readonly name = 'StoryEndedAppError';
}

export interface DeviceAppInput extends AppWatchInput {
  readonly log: (line: string) => void;
}

const endsApp = (error: unknown): error is AppExitedError | AppHungError =>
  error instanceof AppExitedError || error instanceof AppHungError;

/**
 * The app under test on one device. A story that ends it does not end the capture (ADR 0065): the
 * app is started again. What a story leaves behind, a timer that throws or opens a dialog, may hit
 * a later one, so a story is blamed only for what it does as the first one after a start.
 */
export class DeviceApp {
  /** The stories that have ended the app since one last did not. */
  private readonly endedBy: string[] = [];
  private isFresh = false;

  constructor(private readonly input: DeviceAppInput) {}

  /** Whether nothing was captured since the app was last started, asked when something is about to. */
  takeFresh(): boolean {
    const { isFresh } = this;
    this.isFresh = false;
    return isFresh;
  }

  /**
   * Start the app again; `why` completes "starting the app again". `change` sets the device
   * differently for it, while nothing listens to the app that is there.
   */
  async relaunch(why: string, change?: () => Promise<void>): Promise<void> {
    const { driver, channel, bundleId, log } = this.input;
    log(`starting the app again${why}`);
    const launch = (): Promise<void> => driver.launch(bundleId, {});
    await whileAppRuns(this.input, 'as it was started again', async () => {
      await channel.relaunch?.(() => (change === undefined ? launch() : change().then(launch)));
    });
    this.isFresh = true;
  }

  /**
   * Run `work`, which captures `storyId`, and once more in a new app if this one ends. Rejects with
   * a `StoryEndedAppError` when it ends that one too, with the app started again for the next story.
   */
  async capture<T>(
    storyId: string,
    work: (signal: AbortSignal) => Promise<T>,
    stop?: AbortSignal,
  ): Promise<T> {
    const isFresh = this.isFresh;
    const ended = await this.attempt(storyId, work);
    if (!('error' in ended)) {
      this.endedBy.length = 0;
      return ended.value;
    }
    stop?.throwIfAborted();
    const { message } = ended.error;
    if (!isFresh) {
      this.input.log(`${message}. The story is captured once more: an earlier one may be to blame`);
      await this.relaunch('');
      return this.capture(storyId, work, stop);
    }
    this.endedBy.push(storyId);
    if (this.endedBy.length === maxEndedInARow) {
      throw new TargusError(
        'internal',
        `${message}. It was the last of ${maxEndedInARow} stories in a row to do so ` +
          `(${this.endedBy.join(', ')}); the partial capture was discarded`,
        { cause: ended.error },
      );
    }
    await this.relaunch(`, after ${storyId}`);
    throw new StoryEndedAppError(message);
  }

  /** `work`, or how it ended the app. Nothing of it runs on by then, or it would reach the next. */
  private async attempt<T>(
    storyId: string,
    work: (signal: AbortSignal) => Promise<T>,
  ): Promise<{ readonly value: T } | { readonly error: Error }> {
    let working: Promise<unknown> | undefined;
    try {
      const value = await whileAppRuns(this.input, `while it showed ${storyId}`, (signal) => {
        const started = work(signal);
        working = started;
        return started;
      });
      return { value };
    } catch (error) {
      if (!endsApp(error)) throw error;
      await working?.catch(() => undefined);
      return { error };
    }
  }
}
