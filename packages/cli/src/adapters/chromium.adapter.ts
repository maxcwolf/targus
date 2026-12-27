import { TargusError } from '@targus/core';
import type { BrowserType } from 'playwright-core';

import type { BrowserPages } from './browser-page.ts';
import { wrapPage } from './playwright-page.adapter.ts';

/** The browser window size a web capture renders at, in CSS pixels. */
export interface Viewport {
  readonly width: number;
  readonly height: number;
}

export interface ChromiumOptions {
  /** Device pixels per CSS pixel; the captures are this many times the CSS size. */
  readonly pixelRatio: number;
}

/** A launched browser, which a web capture opens a page in for every story. */
export interface BrowserSession extends BrowserPages {
  /** Browser name and version, e.g. `chromium 141.0.7390.37`; stored as the build's device. */
  readonly browser: string;
  /** Resolves when the browser itself crashes or is closed, by anyone. */
  readonly gone: Promise<void>;
  close(): Promise<void>;
}

/** The part of the `playwright-core` module the launcher uses. */
export interface PlaywrightModule {
  readonly chromium: BrowserType;
}

/** `playwright-core` is an optional peer dependency, loaded only for web captures (ADR 0037). */
export const loadPlaywrightCore = (): Promise<PlaywrightModule> => import('playwright-core');

/**
 * Draw every tile of the page in full each time. By default Chromium redraws only what changed,
 * over the last picture, which leaves edges and glyphs a shade off, or not, from run to run.
 */
const launchArguments = ['--disable-partial-raster'];

/**
 * A signal is the CLI's to handle: Playwright would close the browser under the capture, which then
 * looks like a crash.
 */
const signals = { handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false };

const missingPlaywright =
  'web capture needs the playwright-core package: add it to the project that runs targus ' +
  '(e.g. `yarn add -D playwright-core`), and run in the mcr.microsoft.com/playwright image ' +
  'of the same version';

function launchFailure(error: unknown): TargusError {
  const reason = error instanceof Error ? error.message.split('\n')[0] : String(error);
  return new TargusError(
    'bad_request',
    `cannot start Chromium (${reason}): run in the mcr.microsoft.com/playwright image that ` +
      'matches your playwright-core version, or install the browser with ' +
      '`npx playwright-core install chromium`',
    { cause: error },
  );
}

/**
 * Launch headless Chromium. Every page has a browser context of its own, so nothing one story
 * leaves behind reaches the next, and the determinism defaults of ADR 0037: reduced motion, light
 * colour scheme, `en-US` and UTC.
 */
export async function launchChromium(
  options: ChromiumOptions,
  load: () => Promise<PlaywrightModule> = loadPlaywrightCore,
): Promise<BrowserSession> {
  const playwright = await load().catch((error: unknown) => {
    throw new TargusError('bad_request', missingPlaywright, { cause: error });
  });
  const browser = await playwright.chromium
    .launch({ args: launchArguments, ...signals })
    .catch((error: unknown) => {
      throw launchFailure(error);
    });
  return {
    browser: `chromium ${browser.version()}`,
    gone: new Promise((resolve) => {
      browser.once('disconnected', () => {
        resolve();
      });
    }),
    openPage: async ({ width, height }) => {
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: options.pixelRatio,
        reducedMotion: 'reduce',
        colorScheme: 'light',
        locale: 'en-US',
        timezoneId: 'UTC',
      });
      return wrapPage(await context.newPage());
    },
    close: () => browser.close(),
  };
}
