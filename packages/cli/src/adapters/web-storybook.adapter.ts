import {
  clippedBy,
  describeStory,
  parseCaptureParameters,
  TargusError,
  unsupportedChromaticKeys,
  type CaptureMode,
  type Clipped,
  type IgnoredRegion,
  type ReportedStory,
  type StoryIndexEntry,
  type StorybookChannel,
  type StorySelection,
} from '@targus/core';

import { ignoredRegions } from '../capture/ignored-regions.ts';
import { inPage } from '../capture/in-page.ts';
import { parseStorybookIndex } from '../capture/storybook-index.ts';
import { storyArea } from '../capture/story-area.ts';
import { storyUrl } from '../capture/storybook-url.ts';
import { stopAnimations } from '../capture/web-page-scripts.ts';
import {
  listenToPreview,
  readLateError,
  recordPreview,
  type StoryParametersRead,
} from '../capture/web-preview-scripts.ts';
import {
  drawsSomething,
  isHidden,
  locate,
  measureIgnored,
  measureStory,
  scrolledIn,
  type PageBox,
  type StoryDrawing,
} from '../capture/web-story-drawing.ts';
import type { BrowserPages, ViewportSize } from './browser-page.ts';
import { OpenStory, withTimeout } from './open-story.ts';

export interface WebStorybookOptions {
  /** Base URL of the built Storybook, without a trailing slash. */
  readonly baseUrl: string;
  /** The viewport a page opens at, unless a mode has one of its own. */
  readonly viewport: ViewportSize;
  /** Device pixels per CSS pixel of the pages. */
  readonly pixelRatio: number;
  /** The element a capture is cropped to (ADR 0037). */
  readonly rootSelector?: string;
  readonly fetch?: (url: string) => Promise<Response>;
  /** Told, for each story, which of its `parameters.chromatic` targus does not support. */
  readonly onUnsupported?: (storyId: string, keys: readonly string[]) => void;
}

/** The browser a `WebStorybook` opens its pages in. */
export interface StorybookBrowser extends BrowserPages {
  /** Resolves when the browser crashes or closes. */
  readonly gone: Promise<void>;
}

/** Storybook renders every story into this element. */
export const storybookRootSelector = '#storybook-root';

/** Elements a story marks as not to be compared, as Chromatic reads them and targus's own. */
const ignoredSelectors = [
  '[data-targus="ignore"]',
  '[data-chromatic="ignore"]',
  '.chromatic-ignore',
];

const closeTimeoutMs = 5000;
const screenshotTimeoutMs = 30_000;
const indexTimeoutMs = 30_000;

const fetchIndex = (url: string): Promise<Response> =>
  fetch(url, { signal: AbortSignal.timeout(indexTimeoutMs) });

/**
 * The Storybook channel of a web capture (ADR 0037, ADR 0054). Each selection opens
 * `iframe.html?id=…` in a new page that shares nothing with the last one, so a story that hangs,
 * crashes its page or fills the storage costs only itself. The preview's story store gives the
 * story's parameters, its render or error event decides the selection. It also takes the
 * screenshots, cropped to what the story drew.
 */
export class WebStorybook implements StorybookChannel {
  /** Modes are captured as variants: each sets globals and maybe the viewport. */
  readonly supportsModes = true;
  private story: OpenStory | null = null;
  private selectors: readonly string[] = ignoredSelectors;
  private regions: readonly IgnoredRegion[] = [];
  private scrolled = 0;
  private broken = false;

  constructor(
    private readonly browser: StorybookBrowser,
    private readonly options: WebStorybookOptions,
  ) {}

  /** Whether the last story failed because the preview itself did not start, as all others will. */
  get previewBroken(): boolean {
    return this.broken;
  }

  async getIndex(): Promise<readonly StoryIndexEntry[]> {
    const url = `${this.options.baseUrl}/index.json`;
    const response = await (this.options.fetch ?? fetchIndex)(url).catch((error: unknown) => {
      throw new TargusError('bad_request', `cannot fetch ${url}: is the Storybook reachable?`, {
        cause: error,
      });
    });
    if (!response.ok) {
      throw new TargusError(
        'bad_request',
        `${url} answered ${response.status}: is --storybook a built Storybook (storybook build)?`,
      );
    }
    const body: unknown = await response.json().catch((error: unknown) => {
      throw new TargusError(
        'bad_request',
        `${url} is not JSON: pass the address of a Storybook, without ?path=…, or the directory ` +
          '`storybook build` wrote. A page that asks for a sign-in answers like this too',
        { cause: error },
      );
    });
    return parseStorybookIndex(body, url);
  }

  /**
   * Open the story and wait until it is ready for a screenshot. The parameters come first: a
   * skipped story, and one with modes that is opened without one, need not render at all.
   */
  async selectStory(
    storyId: string,
    timeoutMs: number,
    mode?: CaptureMode,
  ): Promise<StorySelection> {
    this.broken = false;
    const story = await this.open(storyId, timeoutMs, mode);
    const read = await this.readParameters(story);
    if (!read.found) return { kind: 'error', message: read.message };
    const parsed = parseCaptureParameters(read);
    if (!parsed.ok) return { kind: 'error', message: parsed.message };
    const { parameters } = parsed;
    if (parameters.skip) return { kind: 'rendered', parameters };
    this.reportUnsupported(storyId, read.chromatic);
    if (mode === undefined && parameters.modes !== undefined)
      return { kind: 'rendered', parameters };
    const outcome = await story.whenRendered();
    if (outcome.kind === 'error') return outcome;
    if (mode !== undefined) await story.applyGlobals(mode.globals);
    await story.whenLoaded();
    this.selectors = [...ignoredSelectors, ...(parameters.ignoreSelectors ?? [])];
    return { kind: 'rendered', parameters };
  }

  /**
   * What the story drew: its root element, however tall, with any dialog or menu it put elsewhere
   * on the page, or the viewport (see `storyArea`). Rejects when the story has failed since it
   * rendered.
   */
  async screenshot(): Promise<Uint8Array> {
    const { story } = this;
    if (story === null) throw new Error('no story is open');
    const late = await story.evaluate<string | null>(inPage(readLateError), 'did not answer');
    if (late !== null) throw new Error(late);
    await story.evaluate(inPage(stopAnimations), 'did not stop its animations');
    const selector = this.options.rootSelector ?? storybookRootSelector;
    const drawing = await story.evaluate<StoryDrawing>(
      inPage(measureStory, isHidden, locate, drawsSomething, scrolledIn, selector),
      'could not be measured',
    );
    const ignored = await story.evaluate<PageBox[]>(
      inPage(measureIgnored, this.selectors),
      'could not be measured',
    );
    this.scrolled = drawing.scrolled;
    const { clip, isViewport } = storyArea(drawing);
    this.regions = ignoredRegions(ignored, clip, this.options.pixelRatio);
    const base = { animations: 'disabled', caret: 'hide', timeout: screenshotTimeoutMs } as const;
    return story.page.screenshot(
      isViewport ? { ...base, fullPage: false } : { ...base, fullPage: true, clip },
    );
  }

  /** The areas of the last screenshot that are not compared, in its pixels. */
  ignoredRegions(): Promise<readonly IgnoredRegion[]> {
    return Promise.resolve(this.regions);
  }

  /** Whether the last screenshot shows only a part of something that scrolls. */
  clipped(): Promise<Clipped | null> {
    // Sizes are rounded, so an element that shows all it has can still be a pixel off.
    return Promise.resolve(this.scrolled > 1 ? clippedBy('inner', this.scrolled) : null);
  }

  async describeStory(): Promise<ReportedStory | null> {
    const docs = (await this.story?.readDocs()) ?? null;
    return docs === null ? null : { ...describeStory(docs.payload), hasPlay: docs.hasPlay };
  }

  whenDisconnected(): Promise<void> {
    return this.browser.gone;
  }

  /** Close the page that is open, if any. The browser stays, for other pages. */
  async close(): Promise<void> {
    const { story } = this;
    this.story = null;
    if (story === null) return;
    // A page that will not close is left behind; the browser takes it along when it closes.
    await withTimeout(story.page.close(), closeTimeoutMs, () => 'stuck').catch(() => undefined);
  }

  private async open(
    storyId: string,
    timeoutMs: number,
    mode: CaptureMode | undefined,
  ): Promise<OpenStory> {
    await this.close();
    const { baseUrl, viewport } = this.options;
    const page = await this.browser.openPage({
      width: mode?.viewport?.width ?? viewport.width,
      height: mode?.viewport?.height ?? viewport.height,
    });
    const story = new OpenStory(page, storyId, timeoutMs);
    this.story = story;
    await page.addInitScript(inPage(recordPreview, listenToPreview));
    await page.goto(storyUrl(baseUrl, storyId, mode?.globals), { timeout: timeoutMs });
    return story;
  }

  private async readParameters(story: OpenStory): Promise<StoryParametersRead> {
    try {
      const read = await story.readParameters();
      this.broken = !read.found && !(await story.previewStarted());
      return read;
    } catch (error) {
      this.broken = !(await story.previewStarted());
      throw error;
    }
  }

  private reportUnsupported(storyId: string, chromatic: unknown): void {
    const keys = unsupportedChromaticKeys(chromatic);
    if (keys.length > 0) this.options.onUnsupported?.(storyId, keys);
  }
}
