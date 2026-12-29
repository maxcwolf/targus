import { inPage } from '../capture/in-page.ts';
import { pendingAssets, waitForAssets } from '../capture/web-page-scripts.ts';
import {
  applyGlobals,
  hasStarted,
  isPlaying,
  readStoryOutcome,
  readStoryParameters,
  waitForStore,
  type PreviewOutcome,
  type StoryParametersRead,
} from '../capture/web-preview-scripts.ts';
import { unfinishedPlay } from '../capture/play-error.ts';
import { readStoryDocs, toMarked, type StoryDocs } from '../capture/web-story-docs.ts';
import type { BrowserPage } from './browser-page.ts';

/** How long the network has to be quiet before a story counts as loaded. */
const networkQuietMs = 150;
/** The longest a story's requests are waited for: some never end, such as a long poll. */
const networkLimitMs = 5000;
/** How long a page that already took too long may take to say why. */
const lastWordsMs = 1000;

class PageTimeoutError extends Error {}

/** Reject with `message()` when `work` takes longer than `ms`. */
export function withTimeout<T>(work: Promise<T>, ms: number, message: () => string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const expired = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new PageTimeoutError(message()));
    }, ms);
  });
  return Promise.race([work, expired]).finally(() => {
    clearTimeout(timer);
  });
}

/** One story open in a page of its own. Nothing it is asked waits longer than `timeoutMs`. */
export class OpenStory {
  constructor(
    readonly page: BrowserPage,
    private readonly id: string,
    private readonly timeoutMs: number,
  ) {}

  /** Evaluate `expression` in the page; `failure` says what did not happen when it takes too long. */
  evaluate<T>(expression: string, failure: string): Promise<T> {
    return withTimeout(this.page.evaluate<T>(expression), this.timeoutMs, () => {
      const [thrown] = this.page.errors;
      const cause = thrown === undefined ? '' : `; the page threw: ${thrown}`;
      return `story ${this.id} ${failure} within ${this.timeoutMs} ms${cause}`;
    });
  }

  /** The story's raw parameters, which the preview knows before it renders the story. */
  readParameters(): Promise<StoryParametersRead> {
    return this.evaluate(inPage(readStoryParameters, waitForStore, this.id), 'could not be loaded');
  }

  /** What Storybook knows of the story; null for a page that is stuck, or does not know it. */
  readDocs(): Promise<StoryDocs | null> {
    const asked = this.page.evaluate<StoryDocs | null>(inPage(readStoryDocs, toMarked, this.id));
    return withTimeout(asked, lastWordsMs, () => 'the page is stuck').catch(() => null);
  }

  whenRendered(): Promise<PreviewOutcome> {
    return this.whileItPlays(this.evaluate(inPage(readStoryOutcome), 'did not render'));
  }

  /** Whether the preview started, so that what went wrong is this story's own problem. */
  previewStarted(): Promise<boolean> {
    const asked = this.page.evaluate<boolean>(inPage(hasStarted));
    return withTimeout(asked, lastWordsMs, () => 'the page is stuck').catch(() => true);
  }

  /** Make sure a mode's globals are in force; one that Storybook does not take is an error. */
  async applyGlobals(globals: Readonly<Record<string, unknown>>): Promise<void> {
    const refused = await this.whileItPlays(
      this.evaluate<string[]>(
        inPage(applyGlobals, globals),
        'did not render again with the globals of its mode',
      ),
    );
    if (refused.length > 0) {
      throw new Error(
        `Storybook did not set the global ${refused.join(', ')}: declare it in initialGlobals or ` +
          'globalTypes of .storybook/preview',
      );
    }
  }

  /**
   * Wait until the story has everything it asked for: its images and fonts, then its requests,
   * then the images those brought. One that never arrives is an error that names it, since a
   * half-loaded picture would pass as a stable one.
   */
  async whenLoaded(): Promise<void> {
    await this.whenAssetsLoaded();
    await this.page.whenNetworkQuiet(networkQuietMs, networkLimitMs);
    await this.whenAssetsLoaded();
  }

  /** `render`, whose timeout is put down to the play function when the story still waits for it. */
  private async whileItPlays<T>(render: Promise<T>): Promise<T> {
    try {
      return await render;
    } catch (error) {
      if (!(error instanceof PageTimeoutError)) throw error;
      const asked = this.page.evaluate<boolean>(inPage(isPlaying));
      const playing = await withTimeout(asked, lastWordsMs, () => '').catch(() => false);
      throw playing ? new Error(unfinishedPlay(this.timeoutMs), { cause: error }) : error;
    }
  }

  private async whenAssetsLoaded(): Promise<void> {
    try {
      await this.evaluate(inPage(waitForAssets), 'did not finish loading');
    } catch (error) {
      if (!(error instanceof PageTimeoutError)) throw error;
      const asked = this.page.evaluate<string[]>(inPage(pendingAssets));
      const pending = await withTimeout(asked, lastWordsMs, () => '').catch(() => []);
      if (pending.length === 0) throw error;
      throw new Error(
        `story ${this.id} was still loading ${pending.join(', ')} after ${this.timeoutMs} ms`,
        { cause: error },
      );
    }
  }
}
