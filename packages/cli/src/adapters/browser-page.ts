import type { PageBox } from '../capture/web-story-drawing.ts';

export interface ViewportSize {
  readonly width: number;
  readonly height: number;
}

/** The screenshot options the web capture uses; a subset of Playwright's. */
export interface PageScreenshotOptions {
  readonly clip?: PageBox;
  readonly fullPage: boolean;
  readonly animations: 'disabled';
  readonly caret: 'hide';
  readonly timeout: number;
}

/**
 * The browser page a web capture drives: the few Playwright `Page` methods it needs, so the
 * capture can be tested without a browser. `playwright-page.adapter.ts` wraps a real page into it.
 */
export interface BrowserPage {
  addInitScript(script: string): Promise<void>;
  /** Start loading `url`; resolves once the browser has the start of the document. */
  goto(url: string, options: { readonly timeout: number }): Promise<void>;
  evaluate<T>(expression: string): Promise<T>;
  screenshot(options: PageScreenshotOptions): Promise<Uint8Array>;
  /**
   * Resolve once no request has been under way for `quietMs`, or after `timeoutMs`. Connections
   * that stay open by design (websockets, event streams) do not count.
   */
  whenNetworkQuiet(quietMs: number, timeoutMs: number): Promise<void>;
  /** The messages of errors nothing in the page caught, oldest first. */
  readonly errors: readonly string[];
  close(): Promise<void>;
}

/** Opens pages that share nothing: no cookies, no storage, no cache. */
export interface BrowserPages {
  openPage(viewport: ViewportSize): Promise<BrowserPage>;
}
