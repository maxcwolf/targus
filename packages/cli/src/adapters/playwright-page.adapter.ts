import type { Page } from 'playwright-core';

import type { BrowserPage } from './browser-page.ts';
import { NetworkWatch } from './network-watch.adapter.ts';

/** A Playwright error as a story's error: one line, without the name of the call or a stack. */
function asStoryError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  const [line = ''] = message.replace(/^page\.\w+: /, '').split('\n');
  return new Error(line, { cause: error });
}

/** The `BrowserPage` view of a Playwright page that has a browser context of its own. */
export function wrapPage(page: Page): BrowserPage {
  const network = new NetworkWatch(page);
  const errors: string[] = [];
  page.on('pageerror', (error) => {
    errors.push(error.message);
  });
  return {
    errors,
    addInitScript: async (script) => {
      await page.addInitScript(script);
    },
    goto: async (url, { timeout }) => {
      await page.goto(url, { timeout, waitUntil: 'commit' });
    },
    evaluate: <T>(expression: string) =>
      page.evaluate<T>(expression).catch((error: unknown) => {
        throw asStoryError(error);
      }),
    screenshot: async (options) => new Uint8Array(await page.screenshot(options)),
    whenNetworkQuiet: (quietMs, timeoutMs) => network.whenQuiet(quietMs, timeoutMs),
    close: () => page.context().close(),
  };
}
