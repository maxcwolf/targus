import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createFakeClock } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeBrowser, type ScriptedStory } from '../adapters/browser-page.fake.ts';
import type { ChromiumOptions } from '../adapters/chromium.adapter.ts';
import { readCaptureManifest } from '../capture/manifest.ts';
import {
  defaultWebCaptureDeps,
  runWebCapture,
  systemName,
  type WebCaptureDeps,
  type WebCaptureOptions,
} from './capture-web.ts';
import { BrowserGoneError, defaultConcurrency } from './capture-web-stories.ts';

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

let out: string;
let lines: string[];

beforeEach(async () => {
  out = await mkdtemp(path.join(tmpdir(), 'targus-web-capture-'));
  lines = [];
});

afterEach(async () => {
  await rm(out, { recursive: true, force: true });
});

function options(overrides: Partial<WebCaptureOptions> = {}): WebCaptureOptions {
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

interface Harness {
  readonly deps: WebCaptureDeps;
  readonly browser: FakeBrowser;
  readonly events: string[];
  readonly launched: ChromiumOptions[];
}

function harness(
  scripted: Record<string, ScriptedStory> = stories,
  indexBody: unknown = index,
): Harness {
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

describe('runWebCapture', () => {
  it('serves the directory, captures every story and writes a web manifest', async () => {
    const { deps, browser, events, launched } = harness();
    const manifest = await runWebCapture(options({ pixelRatio: 2, concurrency: 1 }), deps);

    expect(launched).toEqual([{ pixelRatio: 2 }]);
    expect(browser.visited[0]).toBe(
      'http://127.0.0.1:6006/iframe.html?id=a--one&viewMode=story&chromatic=true',
    );
    expect(events).toEqual(['serve storybook-static', 'launch', 'browser closed', 'server closed']);
    expect(manifest.summary).toMatchObject({
      platform: 'web',
      device: { udid: null, name: 'chromium 141.0.1' },
      app: null,
      storybook: 'storybook-static',
      viewport: { width: 1200, height: 900 },
      pixelRatio: 2,
      captured: 1,
      failed: 1,
      skipped: [{ storyId: 'a--skip', reason: 'parameter' }],
    });
    expect(manifest.stories.map((story) => [story.id, story.width, story.height])).toEqual([
      ['a--one', 320, 80],
      ['b--bad', 0, 0],
    ]);
    expect(manifest.stories[1]?.error).toBe('B: broke');
    expect((await readdir(out)).sort()).toEqual(['a--one.png', 'manifest.json']);
    expect(await readCaptureManifest(out)).toEqual(manifest);
    expect(lines[0]).toBe(
      'opening storybook-static in chromium 141.0.1 at 1200x900, pixel ratio 2, concurrency 1',
    );
    expect(lines).toContain('2/3 a--skip SKIPPED (by its parameters)');
    expect(lines).toContain('captured 1/2 snapshots in 0.0s');
  });

  it('opens a URL as it is, without a server, and honours filter and limit', async () => {
    const { deps, browser, events } = harness();
    await runWebCapture(
      options({ storybook: 'https://sb.example.com/', filter: 'a--', limit: 1 }),
      deps,
    );
    expect(events).toEqual(['launch', 'browser closed']);
    expect(browser.visited).toEqual([
      'https://sb.example.com/iframe.html?id=a--one&viewMode=story&chromatic=true',
    ]);
  });
});

describe('runWebCapture when things go wrong', () => {
  it('marks a story whose screenshots keep changing as unstable', async () => {
    const { deps } = harness({ 'a--one': { event: 'storyRendered', flicker: true } });
    const manifest = await runWebCapture(options({ filter: 'a--one' }), deps);
    expect(manifest.summary.unstable).toEqual(['a--one']);
  });

  it('stops at once when the browser crashes, and still closes everything', async () => {
    const { deps, browser, events } = harness();
    const crashing = {
      ...deps,
      sleep: () => {
        browser.crash();
        return new Promise<void>((resolve) => setTimeout(resolve, 5));
      },
    };
    const run = runWebCapture(options({ settle: 1, filter: 'a--one' }), crashing);
    await expect(run).rejects.toBeInstanceOf(BrowserGoneError);
    await expect(run).rejects.toThrow(
      'the browser crashed or closed with 0 of 1 stories done; the partial capture was discarded',
    );
    expect(events).toEqual(['serve storybook-static', 'launch', 'browser closed', 'server closed']);
    expect(await readdir(out)).toEqual([]);
  });

  it('closes the server when the browser cannot start', async () => {
    const { deps, events } = harness();
    const failing = { ...deps, launch: () => Promise.reject(new Error('no browser')) };
    await expect(runWebCapture(options(), failing)).rejects.toThrow('no browser');
    expect(events).toEqual(['serve storybook-static', 'server closed']);
  });
});

/** An `index.json` that lists stories with these ids. */
const indexOf = (ids: readonly string[]) => ({
  v: 5,
  entries: Object.fromEntries(ids.map((id) => [id, { id, title: 'T', name: id, type: 'story' }])),
});

const ids = ['a--1', 'a--2', 'a--3', 'a--4', 'a--5'];

describe('runWebCapture, several stories at a time', () => {
  it('lists the stories in the order of the index, whichever is done first', async () => {
    const slowFirst = Object.fromEntries(
      ids.map((id, i) => [
        id,
        { event: 'storyRendered', parameters: { targus: { delay: i === 0 ? 20 : 0 } } },
      ]),
    );
    const { deps, browser } = harness(slowFirst, indexOf(ids));
    const slow = {
      ...deps,
      sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    };
    const manifest = await runWebCapture(options({ concurrency: 2 }), slow);
    expect(manifest.stories.map((story) => story.id)).toEqual(ids);
    expect(lines.find((line) => line.includes('render='))).toMatch(/^1\/5 a--2 /);
    expect(browser.pages.every((page) => page.closed)).toBe(true);
  });

  it('counts the Chromatic parameters it ignores', async () => {
    const story = (chromatic: object) => ({ event: 'storyRendered', parameters: { chromatic } });
    const { deps } = harness(
      {
        'a--1': story({ forcedColors: 'active', cropToViewport: true }),
        'a--2': story({ cropToViewport: true, delay: 1 }),
      },
      indexOf(['a--1', 'a--2']),
    );
    await runWebCapture(options(), deps);
    expect(lines).toContain(
      'warning: targus ignores these parameters.chromatic (number of stories): ' +
        'cropToViewport (2), forcedColors (1)',
    );
  });
});

describe('runWebCapture on a Storybook with a broken preview', () => {
  it('stops early when the preview starts for no story', async () => {
    const broken = { noStore: true, event: 'configError', payload: { message: 'missing env' } };
    const { deps, browser } = harness(
      Object.fromEntries(ids.map((id) => [id, broken])),
      indexOf(ids),
    );
    await expect(runWebCapture(options({ concurrency: 1 }), deps)).rejects.toThrow(
      'the Storybook preview does not start, so no story can be captured: missing env',
    );
    expect(browser.visited).toHaveLength(3);
  });

  it('goes on when the preview started once', async () => {
    const broken = { noStore: true, event: 'configError' };
    const { deps } = harness(
      { ...Object.fromEntries(ids.map((id) => [id, broken])), 'a--1': { event: 'storyRendered' } },
      indexOf(ids),
    );
    const manifest = await runWebCapture(options({ concurrency: 1 }), deps);
    expect(manifest.summary).toMatchObject({ captured: 1, failed: 4 });
  });
});

describe('runWebCapture with a slow story', () => {
  it('says which story it is still at', async () => {
    vi.useFakeTimers();
    const { deps } = harness({ 'a--1': { event: 'storyRendered' } }, indexOf(['a--1']));
    let finish = (): void => undefined;
    const stuck = {
      ...deps,
      sleep: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    };
    const run = runWebCapture(
      // At an address, so that reading files, which no fake timer waits for, is not part of it.
      options({ stabilityGap: 1, storybook: 'http://localhost:6006' }),
      stuck,
    );
    await vi.advanceTimersByTimeAsync(31_000);
    expect(lines.filter((line) => line === 'still capturing a--1')).toHaveLength(2);
    vi.useRealTimers();
    const release = setInterval(() => {
      finish();
    }, 1);
    await run;
    clearInterval(release);
  });
});

describe('runWebCapture and what it records or refuses', () => {
  it('warns that a capture without a story cannot be compared', async () => {
    const manifest = await runWebCapture(options({ filter: 'nope' }), harness().deps);

    expect(manifest.stories).toEqual([]);
    expect(manifest.summary.device.runtime).toBe(systemName());
    expect(lines.at(-1)).toMatch(/^warning: --filter or --limit left out every story/);
  });

  it('refuses a directory that is not a built Storybook before it opens a browser', async () => {
    const { deps, events } = harness();
    const run = runWebCapture(options({ storybook: out }), {
      ...deps,
      serve: defaultWebCaptureDeps.serve,
    });

    await expect(run).rejects.toThrow(out);
    expect(events).toEqual([]);
  });

  it('names the operating system as people do', () => {
    expect(['Darwin', 'Windows_NT', 'Linux'].map((type) => systemName(type))).toEqual([
      'macOS',
      'Windows',
      'Linux',
    ]);
  });
});

describe('defaultConcurrency', () => {
  it('is half the processors, from 2 to 8', () => {
    expect([1, 4, 10, 64].map((processors) => defaultConcurrency(processors))).toEqual([
      2, 2, 5, 8,
    ]);
    expect(defaultConcurrency()).toBeGreaterThanOrEqual(2);
  });
});
