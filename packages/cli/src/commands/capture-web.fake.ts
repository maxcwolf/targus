import path from 'node:path';

import { createFakeClock } from '@targus/core';

import { FakeBrowser, type ScriptedStory } from '../adapters/browser-page.fake.ts';
import type { ChromiumOptions } from '../adapters/chromium.adapter.ts';
import type { WebCaptureDeps, WebCaptureOptions } from './capture-web.ts';

const index = {
  v: 5,
  entries: {
    'a--one': { id: 'a--one', title: 'A', name: 'One', type: 'story' },
    'a--skip': { id: 'a--skip', title: 'A', name: 'Skip', type: 'story' },
    'b--bad': { id: 'b--bad', title: 'B', name: 'Bad', type: 'story' },
    'b--docs': { id: 'b--docs', title: 'B', name: 'Docs', type: 'docs' },
  },
};

const stories: Record<string, ScriptedStory> = {
  'a--one': { event: 'storyRendered', color: [10, 20, 30, 255] },
  'a--skip': { event: 'storyRendered', parameters: { chromatic: { disableSnapshot: true } } },
  'b--bad': { event: 'storyErrored', payload: { title: 'B', description: 'broke' } },
};

/** Test-only: a quick web capture of `storybook-static` into `out`. */
export function webOptions(
  out: string,
  overrides: Partial<WebCaptureOptions> = {},
): WebCaptureOptions {
  return {
    storybook: 'storybook-static',
    out,
    viewport: { width: 1200, height: 900 },
    pixelRatio: 1,
    settle: 0,
    stabilityGap: 0,
    renderTimeout: 1000,
    attempts: 2,
    ...overrides,
  };
}

export interface WebHarness {
  readonly deps: WebCaptureDeps;
  readonly browser: FakeBrowser;
  readonly events: string[];
  readonly launched: ChromiumOptions[];
}

/** Test-only: a web capture of `scripted` in a fake browser, which logs to `lines`. */
export function webHarness(
  lines: string[],
  scripted: Record<string, ScriptedStory> = stories,
  indexBody: unknown = index,
): WebHarness {
  const browser = new FakeBrowser(scripted);
  const events: string[] = [];
  const launched: ChromiumOptions[] = [];
  const fetchIndex = (url: string): Promise<Response> =>
    Promise.resolve(
      url.endsWith('/index.json') ? Response.json(indexBody) : new Response('', { status: 404 }),
    );
  const deps: WebCaptureDeps = {
    clock: createFakeClock(),
    fetch: fetchIndex,
    sleep: () => Promise.resolve(),
    log: (line) => lines.push(line),
    launch: (launchOptions) => {
      launched.push(launchOptions);
      events.push('launch');
      return Promise.resolve({
        openPage: (size) => browser.openPage(size),
        gone: browser.gone,
        browser: 'chromium 141.0.1',
        close: () => {
          events.push('browser closed');
          return Promise.resolve();
        },
      });
    },
    serve: (dir) => {
      events.push(`serve ${path.basename(dir)}`);
      return Promise.resolve({
        url: 'http://127.0.0.1:6006',
        close: () => {
          events.push('server closed');
          return Promise.resolve();
        },
      });
    },
  };
  return { deps, browser, events, launched };
}
