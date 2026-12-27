import { evaluate } from '../capture/evaluate.fake.ts';
import { encodeSolidPng, type Rgba } from '../capture/solid-png.fake.ts';
import type { BrowserPage, PageScreenshotOptions, ViewportSize } from './browser-page.ts';
import type { StorybookBrowser } from './web-storybook.adapter.ts';

/** How the fake preview answers a story: the event it emits, its payload and parameters. */
export interface ScriptedStory {
  readonly event?: string;
  readonly payload?: unknown;
  readonly parameters?: Record<string, unknown>;
  /** The box of the story's root; null for a page without one. */
  readonly root?: { left: number; top: number; width: number; height: number } | null;
  /** The boxes `querySelectorAll` finds for the selectors of ignored elements. */
  readonly ignored?: readonly { left: number; top: number; width: number; height: number }[];
  /** How high the content of a list in the story is; there is no list if left out. */
  readonly listHeight?: number;
  /** The phases of the render, reported before the event. */
  readonly phases?: readonly string[];
  /** An error the preview reports right after the event. */
  readonly lateError?: string;
  /** The preview never gets a story store: it is broken, or not one targus knows. */
  readonly noStore?: boolean;
  /** An error the page throws and nothing catches. */
  readonly pageError?: string;
  /** An image of the story that never arrives. */
  readonly stuckImage?: string;
  /** The globals the project declares, with their first values. */
  readonly globals?: Record<string, unknown>;
  /** Colour of the screenshots (white by default); `flicker` alternates it on every shot. */
  readonly color?: Rgba;
  readonly flicker?: boolean;
}

type Listener = (payload?: unknown) => void;

/** Size of a viewport screenshot; small so tests stay fast. */
export const fakeViewportShot = { width: 4, height: 3 };

/**
 * A page that runs the real in-page scripts against a fake window, the way a browser would run
 * them against Storybook's preview: init scripts first, then the preview assigns its channel and
 * emits the scripted event.
 */
export class FakePage implements BrowserPage {
  url = '';
  closed = false;
  readonly errors: string[] = [];
  private readonly initScripts: string[] = [];
  private win: Record<string, unknown> = {};
  private story: ScriptedStory = {};
  private globals: Record<string, unknown> = {};
  private shots = 0;

  constructor(
    readonly viewport: ViewportSize,
    private readonly browser: FakeBrowser,
  ) {}

  addInitScript(script: string): Promise<void> {
    this.initScripts.push(script);
    return Promise.resolve();
  }

  goto(url: string): Promise<void> {
    this.url = url;
    this.story = this.browser.stories[new URL(url).searchParams.get('id') ?? ''] ?? {};
    const { event, payload, lateError, pageError, phases = [] } = this.story;
    if (pageError !== undefined) this.errors.push(pageError);
    this.globals = { ...this.story.globals };
    const listeners = new Map<string, Listener[]>([
      [
        'updateGlobals',
        [
          (update) => {
            this.updateGlobals(update, emit);
          },
        ],
      ],
    ]);
    const emit = (name: string, value?: unknown): void => {
      for (const listener of listeners.get(name) ?? []) listener(value);
    };
    this.win = this.windowFor(this.story);
    for (const script of this.initScripts) this.run(script);
    this.win.__STORYBOOK_ADDONS_CHANNEL__ = {
      on: (name: string, listener: Listener) => {
        listeners.set(name, [...(listeners.get(name) ?? []), listener]);
      },
      emit,
    };
    for (const newPhase of phases) emit('storyRenderPhaseChanged', { newPhase });
    if (event !== undefined) {
      setTimeout(() => {
        emit(event, payload);
        if (lateError !== undefined) emit('storyThrewException', { message: lateError });
      }, 1);
    }
    return Promise.resolve();
  }

  evaluate<T>(expression: string): Promise<T> {
    return Promise.resolve(this.run(expression) as T);
  }

  whenNetworkQuiet(): Promise<void> {
    return Promise.resolve();
  }

  screenshot(options: PageScreenshotOptions): Promise<Uint8Array> {
    this.browser.shots.push(options);
    this.shots += 1;
    const { width, height } = options.clip ?? fakeViewportShot;
    const color = this.story.color ?? [255, 255, 255, 255];
    const flipped: Rgba = [255 - color[0], color[1], color[2], color[3]];
    const odd = this.shots % 2 === 1;
    return Promise.resolve(
      encodeSolidPng(width, height, this.story.flicker === true && odd ? flipped : color),
    );
  }

  close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }

  /** Take the globals the project declares and render again, as Storybook does. */
  private updateGlobals(update: unknown, emit: (name: string) => void): void {
    const { globals } = update as { globals: Record<string, unknown> };
    for (const name of Object.keys(this.globals)) {
      if (name in globals) this.globals[name] = globals[name];
    }
    setTimeout(() => {
      emit('storyRendered');
    }, 1);
  }

  private run(expression: string): unknown {
    return evaluate(expression, this.win);
  }

  private windowFor(story: ScriptedStory): Record<string, unknown> {
    const store = {
      loadStory: () => Promise.resolve({ parameters: story.parameters ?? {} }),
      userGlobals: { get: () => this.globals },
    };
    const root = this.elementAt(story.root ?? { left: 0, top: 0, width: 320, height: 80 });
    const image = { complete: false, src: story.stuckImage, addEventListener: () => undefined };
    return {
      scrollX: 0,
      scrollY: 0,
      innerWidth: this.viewport.width,
      innerHeight: this.viewport.height,
      setTimeout,
      requestAnimationFrame: (callback: () => void) => setTimeout(callback, 0),
      getComputedStyle: () => ({
        display: 'block',
        opacity: '1',
        visibility: 'visible',
        position: 'static',
        overflowY: 'auto',
      }),
      document: {
        fonts: Object.assign([], { ready: Promise.resolve() }),
        getAnimations: () => {
          this.browser.animationStops.push(this.browser.shots.length);
          return [];
        },
        images: story.stuckImage === undefined ? [] : [image],
        documentElement: { scrollWidth: this.viewport.width, scrollHeight: 10_000 },
        body: { children: story.listHeight === undefined ? [] : [listOf(story.listHeight)] },
        querySelector: () => (story.root === null ? null : root),
        querySelectorAll: () => (story.ignored ?? []).map((rect) => this.elementAt(rect)),
      },
      ...(story.noStore === true ? {} : { __STORYBOOK_PREVIEW__: { storyStoreValue: store } }),
    };
  }

  private elementAt(rect: { left: number; top: number; width: number; height: number }) {
    const right = rect.left + rect.width;
    const bottom = rect.top + rect.height;
    return { getBoundingClientRect: () => ({ ...rect, right, bottom }) };
  }
}

/** A list 100 high, in the story, with content of a height. */
function listOf(scrollHeight: number): object {
  const box = { left: 0, top: 0, width: 300, height: 100, right: 300, bottom: 100 };
  return {
    id: 'list',
    tagName: 'UL',
    classList: { contains: () => false },
    scrollHeight,
    clientHeight: box.height,
    children: [],
    childNodes: [],
    contains: () => true,
    checkVisibility: () => true,
    getBoundingClientRect: () => box,
  };
}

/** A browser whose pages show the scripted `stories`. */
export class FakeBrowser implements StorybookBrowser {
  readonly pages: FakePage[] = [];
  /** The screenshots taken on any page, oldest first. */
  readonly shots: PageScreenshotOptions[] = [];
  /** How many screenshots there were each time a page's animations were stopped. */
  readonly animationStops: number[] = [];
  readonly gone: Promise<void>;
  /** End the browser: `gone` resolves. */
  readonly crash: () => void;

  constructor(readonly stories: Readonly<Record<string, ScriptedStory>>) {
    let end = (): void => undefined;
    this.gone = new Promise((resolve) => {
      end = resolve;
    });
    this.crash = () => {
      end();
    };
  }

  /** The addresses opened, oldest first. */
  get visited(): string[] {
    return this.pages.map((page) => page.url);
  }

  openPage(viewport: ViewportSize): Promise<FakePage> {
    const page = new FakePage(viewport, this);
    this.pages.push(page);
    return Promise.resolve(page);
  }
}
