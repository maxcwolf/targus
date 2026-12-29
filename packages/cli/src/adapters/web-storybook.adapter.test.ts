import { describe, expect, it } from 'vitest';

import { FakeBrowser, type ScriptedStory } from './browser-page.fake.ts';
import { WebStorybook } from './web-storybook.adapter.ts';

const baseUrl = 'http://127.0.0.1:6006';
const viewport = { width: 1200, height: 900 };
const storyAt = (id: string): string =>
  `${baseUrl}/iframe.html?id=${id}&viewMode=story&chromatic=true`;

type Extra = Partial<ConstructorParameters<typeof WebStorybook>[1]>;

function open(stories: Record<string, ScriptedStory>, fetchBody?: unknown, extra: Extra = {}) {
  const browser = new FakeBrowser(stories);
  const fetchFn = (url: string): Promise<Response> =>
    Promise.resolve(
      url.endsWith('/index.json') && fetchBody !== undefined
        ? Response.json(fetchBody)
        : new Response('missing', { status: 404 }),
    );
  const options = { baseUrl, viewport, pixelRatio: 1, fetch: fetchFn, ...extra };
  return { browser, storybook: new WebStorybook(browser, options) };
}

describe('WebStorybook.getIndex', () => {
  it('lists the stories of index.json and leaves docs out', async () => {
    const { storybook } = open(
      {},
      {
        v: 5,
        entries: {
          'a--one': { id: 'a--one', title: 'A', name: 'One', type: 'story' },
          'a--docs': { id: 'a--docs', title: 'A', name: 'Docs', type: 'docs' },
          'b--two': { id: 'b--two', title: 'B', name: 'Two' },
        },
      },
    );
    await expect(storybook.getIndex()).resolves.toEqual([
      { id: 'a--one', title: 'A', name: 'One' },
      { id: 'b--two', title: 'B', name: 'Two' },
    ]);
  });

  it('explains a missing or malformed index', async () => {
    const missing = open({});
    await expect(missing.storybook.getIndex()).rejects.toThrow(
      `${baseUrl}/index.json answered 404: is --storybook a built Storybook (storybook build)?`,
    );
    const malformed = open({}, { stories: {} });
    await expect(malformed.storybook.getIndex()).rejects.toThrow(/is not a Storybook 7\+ index/);
  });

  it('explains an unreachable Storybook', async () => {
    const { storybook } = open({}, undefined, {
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });
    await expect(storybook.getIndex()).rejects.toThrow(
      `cannot fetch ${baseUrl}/index.json: is the Storybook reachable?`,
    );
  });
});

const rendered = { event: 'storyRendered' } as const;

describe('WebStorybook.selectStory', () => {
  it('opens the story alone and reports it rendered with its parameters', async () => {
    const { browser, storybook } = open({
      'a--one': { ...rendered, parameters: { chromatic: { delay: 600 } } },
    });
    await expect(storybook.selectStory('a--one', 1000)).resolves.toEqual({
      kind: 'rendered',
      parameters: { delay: 600, skip: false },
    });
    expect(browser.visited).toEqual([storyAt('a--one')]);
  });

  it('opens every story in a new page and closes the last one', async () => {
    const { browser, storybook } = open({ 'a--one': rendered, 'a--two': rendered });
    await storybook.selectStory('a--one', 1000);
    await storybook.selectStory('a--two', 1000);
    expect(browser.pages.map((page) => page.closed)).toEqual([true, false]);
    await storybook.close();
    await storybook.close();
    expect(browser.pages.map((page) => page.closed)).toEqual([true, true]);
  });

  it('reports a render error with the preview message', async () => {
    const { storybook } = open({
      'a--bad': { event: 'storyThrewException', payload: { message: 'boom' } },
    });
    await expect(storybook.selectStory('a--bad', 1000)).resolves.toEqual({
      kind: 'error',
      message: 'boom',
    });
    expect(storybook.previewBroken).toBe(false);
  });

  it('skips a story without waiting for it to render, let alone succeed', async () => {
    const parameters = { chromatic: { disableSnapshot: true } };
    const { storybook } = open({
      'a--throws': { event: 'storyThrewException', payload: { message: 'boom' }, parameters },
      'a--never': { parameters },
    });
    for (const id of ['a--throws', 'a--never']) {
      await expect(storybook.selectStory(id, 1000)).resolves.toEqual({
        kind: 'rendered',
        parameters: { delay: null, skip: true },
      });
    }
  });
});

describe('WebStorybook.selectStory, when a story does not come', () => {
  it('reports invalid parameters as an error', async () => {
    const { storybook } = open({
      'a--bad-params': { ...rendered, parameters: { targus: { delay: -5 } } },
    });
    const invalid = await storybook.selectStory('a--bad-params', 1000);
    expect(invalid.kind === 'error' ? invalid.message : '').toMatch(/^invalid parameters\.targus/);
  });

  it('names what the page threw when the story never renders', async () => {
    const { storybook } = open({ 'a--slow': {}, 'a--threw': { pageError: 'x is not defined' } });
    await expect(storybook.selectStory('a--slow', 20)).rejects.toThrow(
      /^story a--slow did not render within 20 ms$/,
    );
    await expect(storybook.selectStory('a--threw', 20)).rejects.toThrow(
      'story a--threw did not render within 20 ms; the page threw: x is not defined',
    );
    expect(storybook.previewBroken).toBe(false);
  });
});

describe('WebStorybook.selectStory, when something else never ends', () => {
  it('blames the play function when that is what never ends', async () => {
    const { storybook } = open({
      'a--hangs': { phases: ['rendering', 'playing'] },
      'a--played': { phases: ['playing', 'played'] },
    });
    await expect(storybook.selectStory('a--hangs', 20)).rejects.toThrow(
      /^play function: it did not finish within 20 ms$/,
    );
    await expect(storybook.selectStory('a--played', 20)).rejects.toThrow('did not render');
  });

  it('knows when the preview itself did not start', async () => {
    const { storybook } = open({
      'a--config': { noStore: true, event: 'configError', payload: { message: 'no env' } },
      'a--dead': { noStore: true, pageError: 'no env' },
      'a--one': rendered,
    });
    await expect(storybook.selectStory('a--config', 1000)).resolves.toEqual({
      kind: 'error',
      message: 'no env',
    });
    expect(storybook.previewBroken).toBe(true);
    await expect(storybook.selectStory('a--dead', 20)).rejects.toThrow(
      'story a--dead could not be loaded within 20 ms; the page threw: no env',
    );
    expect(storybook.previewBroken).toBe(true);
    await storybook.selectStory('a--one', 1000);
    expect(storybook.previewBroken).toBe(false);
  });

  it('reports an image that never arrives as an error that names it', async () => {
    const stuckImage = 'http://x/never.png';
    const { storybook } = open({ 'a--image': { ...rendered, stuckImage } });
    await expect(storybook.selectStory('a--image', 20)).rejects.toThrow(
      'story a--image was still loading http://x/never.png after 20 ms',
    );
  });
});

describe('WebStorybook and Chromatic parameters', () => {
  it('tells which Chromatic parameters it does not support', async () => {
    const told: unknown[] = [];
    const { storybook } = open(
      { 'a--one': { ...rendered, parameters: { chromatic: { cropToViewport: true, delay: 1 } } } },
      undefined,
      { onUnsupported: (id, keys) => told.push([id, keys]) },
    );
    await storybook.selectStory('a--one', 1000);
    expect(told).toEqual([['a--one', ['cropToViewport']]]);
  });
});

describe('WebStorybook modes', () => {
  const dark = { name: 'dark', globals: { theme: 'dark', rtl: false }, viewport: null };
  const globals = { theme: 'light', rtl: false };

  it('opens a mode with its globals in the URL and its viewport', async () => {
    const story = { event: 'storyRendered', globals: { theme: 'dark', rtl: false } };
    const { browser, storybook } = open({ 'a--one': story });
    expect(storybook.supportsModes).toBe(true);
    const size = (width: number | null, height: number | null) => ({
      name: 'phone',
      globals: {},
      viewport: { width, height },
    });
    await storybook.selectStory('a--one', 1000, dark);
    await storybook.selectStory('a--one', 1000, size(390, null));
    await storybook.selectStory('a--one', 1000, size(null, 500));
    await storybook.selectStory('a--one', 1000);
    expect(browser.visited[0]).toBe(`${storyAt('a--one')}&globals=theme:dark;rtl:!false`);
    expect(browser.visited.slice(1)).toEqual(Array(3).fill(storyAt('a--one')));
    expect(browser.pages.map((page) => page.viewport)).toEqual([
      viewport,
      { width: 390, height: 900 },
      { width: 1200, height: 500 },
      viewport,
    ]);
  });

  it('reads the modes of a story that does not render without one', async () => {
    const chromatic = { modes: { dark: { theme: 'dark' } } };
    const { storybook } = open({ 'a--one': { parameters: { chromatic } } });
    await expect(storybook.selectStory('a--one', 1000)).resolves.toMatchObject({
      kind: 'rendered',
      parameters: { modes: [{ name: 'dark' }] },
    });
  });

  it('sets the globals the URL cannot carry, and refuses those that are not declared', async () => {
    const { storybook } = open({ 'a--one': { event: 'storyRendered', globals } });
    const slash = { ...dark, globals: { theme: 'brand/dark' } };
    await expect(storybook.selectStory('a--one', 1000, slash)).resolves.toMatchObject({
      kind: 'rendered',
    });
    const unknown = { ...dark, globals: { theme: 'dark', dir: 'rtl' } };
    await expect(storybook.selectStory('a--one', 1000, unknown)).rejects.toThrow(
      'Storybook did not set the global dir: declare it in initialGlobals or globalTypes of ' +
        '.storybook/preview',
    );
  });
});

describe('WebStorybook.screenshot', () => {
  const base = { animations: 'disabled', caret: 'hide', timeout: 30_000 };

  it('crops to the root in whole pixels, over the full page', async () => {
    const { browser, storybook } = open({
      'a--one': { event: 'storyRendered', root: { left: 0.5, top: 0, width: 100.2, height: 1500 } },
    });
    await storybook.selectStory('a--one', 1000);
    const png = await storybook.screenshot();
    expect([...png.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    const clip = { x: 0, y: 0, width: 101, height: 1500 };
    expect(browser.shots).toEqual([{ ...base, fullPage: true, clip }]);
  });

  it('stops the animations before every screenshot, so the box it measures stands still', async () => {
    const { browser, storybook } = open({ 'a--one': { event: 'storyRendered' } });
    await storybook.selectStory('a--one', 1000);
    await storybook.screenshot();
    await storybook.screenshot();
    expect(browser.animationStops).toEqual([0, 1]);
  });

  it('falls back to the viewport for an empty or missing root', async () => {
    const { browser, storybook } = open({
      'a--empty': { event: 'storyRendered', root: { left: 0, top: 0, width: 1200, height: 0 } },
      'a--none': { event: 'storyRendered', root: null },
    });
    for (const id of ['a--empty', 'a--none']) {
      await storybook.selectStory(id, 1000);
      await storybook.screenshot();
    }
    expect(browser.shots).toEqual([
      { ...base, fullPage: false },
      { ...base, fullPage: false },
    ]);
  });
});

describe('WebStorybook.screenshot of a story with more to say', () => {
  it('answers the ignored regions in pixels of the image', async () => {
    const story = {
      event: 'storyRendered',
      parameters: { chromatic: { ignoreSelectors: ['.clock'] } },
      root: { left: 10, top: 10, width: 200, height: 100 },
      ignored: [{ left: 20, top: 30, width: 50, height: 10 }],
    };
    const { storybook } = open({ 'a--one': story }, undefined, { pixelRatio: 2 });
    await expect(storybook.ignoredRegions()).resolves.toEqual([]);
    await storybook.selectStory('a--one', 1000);
    await storybook.screenshot();
    await expect(storybook.ignoredRegions()).resolves.toEqual([
      { x: 20, y: 40, width: 100, height: 20 },
    ]);
  });

  it('rejects when the story failed after it had rendered, or none is open', async () => {
    const { browser, storybook } = open({
      'a--late': { event: 'storyRendered', lateError: 'boom late' },
    });
    await expect(storybook.screenshot()).rejects.toThrow('no story is open');
    await storybook.selectStory('a--late', 1000);
    await expect(storybook.screenshot()).rejects.toThrow('boom late');
    expect(browser.shots).toEqual([]);
  });
});

describe('WebStorybook.whenDisconnected', () => {
  it('resolves when the browser is gone', async () => {
    const { browser, storybook } = open({});
    browser.crash();
    await expect(storybook.whenDisconnected()).resolves.toBeUndefined();
  });
});

describe('WebStorybook.describeStory', () => {
  it('reads what the story store knows of the open story', async () => {
    const docs = { description: { component: 'The main action' } };
    const { storybook } = open({ 'a--one': { ...rendered, parameters: { docs } } });
    expect(await storybook.describeStory()).toBeNull();

    await storybook.selectStory('a--one', 1000);

    expect(await storybook.describeStory()).toEqual({
      component: { description: 'The main action', props: [] },
      description: null,
      args: [],
      hasPlay: false,
    });
  });

  it('knows nothing of a story in a broken preview', async () => {
    const { storybook } = open({ 'a--one': { ...rendered, noStore: true } });
    await storybook.selectStory('a--one', 1000);
    expect(await storybook.describeStory()).toBeNull();
  });
});
