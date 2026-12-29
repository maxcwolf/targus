import { describe, expect, it } from 'vitest';

import { evaluate } from './evaluate.fake.ts';
import { inPage } from './in-page.ts';
import {
  applyGlobals,
  hasStarted,
  listenToPreview,
  readLateError,
  readStoryOutcome,
  readStoryParameters,
  recordPreview,
  waitForStore,
  type PreviewChannel,
  type PreviewWindow,
  type StoryStore,
} from './web-preview-scripts.ts';

/** A stand-in for Storybook's addons channel: `emit` calls every listener of the event. */
function fakeChannel(): PreviewChannel {
  const listeners = new Map<string, ((payload?: unknown) => void)[]>();
  return {
    on: (event, listener) => {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
    },
    emit: (event, payload) => {
      for (const listener of listeners.get(event) ?? []) listener(payload);
    },
  };
}

function fakeWindow(preview?: PreviewWindow['__STORYBOOK_PREVIEW__']): PreviewWindow {
  return {
    setTimeout: (callback, ms) => setTimeout(callback, ms),
    requestAnimationFrame: (callback) => setTimeout(callback, 0),
    ...(preview === undefined ? {} : { __STORYBOOK_PREVIEW__: preview }),
  };
}

/** A window whose preview is recorded and has its channel. */
function openPreview(preview?: PreviewWindow['__STORYBOOK_PREVIEW__']) {
  const win = fakeWindow(preview);
  recordPreview(win, listenToPreview);
  const channel = fakeChannel();
  win.__STORYBOOK_ADDONS_CHANNEL__ = channel;
  return { win, channel };
}

const storeWith = (parameters: Record<string, unknown>): StoryStore => ({
  loadStory: () => Promise.resolve({ parameters }),
});

describe('recordPreview', () => {
  it('catches the channel Storybook assigns after the script ran', async () => {
    const { win, channel } = openPreview();
    expect(win.__STORYBOOK_ADDONS_CHANNEL__).toBe(channel);
    channel.emit('storyRendered');
    await expect(readStoryOutcome(win)).resolves.toEqual({ kind: 'rendered' });
    expect(readLateError(win)).toBeNull();
  });

  it('attaches at once to a channel that already exists', async () => {
    const channel = fakeChannel();
    const win = { ...fakeWindow(), __STORYBOOK_ADDONS_CHANNEL__: channel };
    recordPreview(win, listenToPreview);
    channel.emit('storyThrewException', { message: 'boom' });
    await expect(readStoryOutcome(win)).resolves.toEqual({ kind: 'error', message: 'boom' });
  });

  it.each([
    ['storyErrored', { title: 'Button', description: 'no args' }, 'Button: no args'],
    ['storyErrored', undefined, 'undefined: undefined'],
    ['storyThrewException', 'plain string', 'plain string'],
    ['playFunctionThrewException', { message: 'click failed' }, 'play function: click failed'],
    ['storyMissing', 'ui-button--x', 'Storybook has no story ui-button--x'],
    ['configError', { message: 'no env' }, 'no env'],
  ])('turns %s into an error message', async (event, payload, message) => {
    const { win, channel } = openPreview();
    channel.emit(event, payload);
    await expect(readStoryOutcome(win)).resolves.toEqual({ kind: 'error', message });
    expect(readLateError(win)).toBeNull();
  });

  it('keeps the first error reported after the story rendered', async () => {
    const { win, channel } = openPreview();
    channel.emit('storyRendered');
    channel.emit('storyThrewException', { message: 'boom late' });
    channel.emit('storyErrored', { title: 'and', description: 'again' });
    await expect(readStoryOutcome(win)).resolves.toEqual({ kind: 'rendered' });
    expect(evaluate(inPage(readLateError), win)).toBe('boom late');
  });
});

describe('recordPreview as page text', () => {
  it('runs in the page', async () => {
    const win = fakeWindow();
    evaluate(inPage(recordPreview, listenToPreview), win);
    win.__STORYBOOK_ADDONS_CHANNEL__ = fakeChannel();
    win.__STORYBOOK_ADDONS_CHANNEL__.emit('storyRendered');
    await expect(evaluate(inPage(readStoryOutcome), win)).resolves.toEqual({ kind: 'rendered' });
  });

  it('reports a page where it never ran', async () => {
    await expect(readStoryOutcome({})).resolves.toEqual({
      kind: 'error',
      message: 'the targus init script did not run in the page',
    });
    expect(readLateError({})).toBeNull();
    expect(hasStarted({})).toBe(false);
  });
});

describe('readStoryParameters', () => {
  it('reads targus, chromatic and the named viewports, without what cannot leave the page', async () => {
    const options = { small: { styles: { width: '360px' } } };
    const { win } = openPreview({
      storyStoreValue: storeWith({
        chromatic: { delay: 600, onLoad: () => undefined },
        viewport: { options },
        layout: 'x',
      }),
    });
    await expect(evaluate(inPage(readStoryParameters, waitForStore, 'a--b'), win)).resolves.toEqual(
      {
        found: true,
        targus: null,
        chromatic: { delay: 600 },
        viewports: options,
      },
    );
  });

  it('reads the store and the viewports of Storybook 7', async () => {
    const viewports = { small: { styles: { width: '360px' } } };
    const { win } = openPreview({ storyStore: storeWith({ viewport: { viewports } }) });
    await expect(readStoryParameters(win, waitForStore, 'a')).resolves.toMatchObject({ viewports });
  });

  it('waits for the store, through the proxy of Storybook 8 that throws until it is ready', async () => {
    const preview: { storyStoreValue?: StoryStore; readonly storyStore: StoryStore } = {
      get storyStore(): StoryStore {
        throw new Error('accessed before initialization');
      },
    };
    const { win } = openPreview(preview);
    const reading = readStoryParameters(win, waitForStore, 'a');
    expect(hasStarted(win)).toBe(false);
    preview.storyStoreValue = { loadStory: () => Promise.resolve({}) };
    await expect(reading).resolves.toEqual({
      found: true,
      targus: null,
      chromatic: null,
      viewports: null,
    });
    expect(hasStarted(win)).toBe(true);
  });
});

describe('readStoryParameters without parameters to read', () => {
  it('says why the preview did not start, or that it has no store', async () => {
    const broken = openPreview();
    const reading = readStoryParameters(broken.win, waitForStore, 'a');
    broken.channel.emit('configError', { message: 'missing env' });
    await expect(reading).resolves.toEqual({ found: false, message: 'missing env' });

    const unknown = openPreview({});
    unknown.channel.emit('storyRendered');
    const message = 'cannot read story parameters: window.__STORYBOOK_PREVIEW__ has no story store';
    await expect(readStoryParameters(unknown.win, waitForStore, 'a')).resolves.toEqual({
      found: false,
      message,
    });
    await expect(readStoryParameters({}, waitForStore, 'a')).resolves.toEqual({
      found: false,
      message,
    });
  });

  it('says why the preview did not start in Storybook 7, which has a store all the same', async () => {
    const { win, channel } = openPreview({ storyStore: storeWith({}) });
    expect(hasStarted(win)).toBe(true);
    channel.emit('configError', { message: 'missing env' });
    expect(hasStarted(win)).toBe(false);
    await expect(readStoryParameters(win, waitForStore, 'a')).resolves.toEqual({
      found: false,
      message: 'missing env',
    });
  });

  it('reports a story file that cannot be loaded', async () => {
    const failing = (reason: unknown): StoryStore => ({
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a page may
      loadStory: () => Promise.reject(reason),
    });
    const { win } = openPreview({ storyStoreValue: failing(new Error('module needs FOO')) });
    await expect(readStoryParameters(win, waitForStore, 'a')).resolves.toEqual({
      found: false,
      message: 'module needs FOO',
    });
    const odd = openPreview({ storyStoreValue: failing('weird') });
    await expect(readStoryParameters(odd.win, waitForStore, 'a')).resolves.toMatchObject({
      message: 'weird',
    });
  });
});

describe('applyGlobals', () => {
  /** A preview that takes the globals it already has and renders again, like Storybook. */
  function previewWith(globals: Record<string, unknown>, key: 'userGlobals' | 'globals') {
    const { win, channel } = openPreview({
      storyStoreValue: { ...storeWith({}), [key]: { get: () => globals } },
    });
    const updates: unknown[] = [];
    channel.on('updateGlobals', (payload) => {
      updates.push(payload);
      const wanted = (payload as { globals: Record<string, unknown> }).globals;
      for (const name of Object.keys(globals)) globals[name] = wanted[name] ?? globals[name];
      setTimeout(() => {
        channel.emit('storyRendered');
      }, 1);
    });
    return { win, channel, updates };
  }

  it('leaves the preview alone when the URL already set them', async () => {
    const { win, updates } = previewWith({ theme: 'dark', bg: { value: '#000' } }, 'userGlobals');
    const wanted = { theme: 'dark', bg: { value: '#000' } };
    await expect(evaluate(inPage(applyGlobals, wanted), win)).resolves.toEqual([]);
    expect(updates).toEqual([]);
  });

  it.each(['userGlobals', 'globals'] as const)(
    'sets those that differ over the channel and waits for the new render (%s)',
    async (key) => {
      const { win, updates } = previewWith({ theme: 'light', scale: 2 }, key);
      const wanted = { theme: 'brand/dark', scale: '2' };
      await expect(applyGlobals(win, wanted)).resolves.toEqual([]);
      expect(updates).toEqual([{ globals: wanted }]);
    },
  );

  it('names the globals the project does not declare', async () => {
    const { win } = previewWith({ theme: 'light' }, 'userGlobals');
    await expect(applyGlobals(win, { theme: 'dark', dir: 'rtl' })).resolves.toEqual(['dir']);
    await expect(applyGlobals({}, { dir: 'rtl' })).resolves.toEqual(['dir']);
  });

  it('stops waiting when the new render fails', async () => {
    const { win, channel } = openPreview({
      storyStoreValue: { ...storeWith({}), userGlobals: { get: () => ({}) } },
    });
    channel.emit('storyRendered');
    channel.on('updateGlobals', () => {
      channel.emit('storyThrewException', { message: 'no dark theme' });
    });
    await expect(applyGlobals(win, { theme: 'dark' })).resolves.toEqual(['theme']);
    expect(readLateError(win)).toBe('no dark theme');
  });
});

describe('inPage', () => {
  it('calls the function with window, JSON arguments and helper functions', () => {
    const fn = (win: { n: number }, twice: (n: number) => number, label: string): string =>
      `${label}${twice(win.n)}`;
    const twice = (n: number): number => n * 2;
    expect(inPage(fn, twice, 'n=')).toMatch(/^\(.*\)\(window, \(.*\), "n="\)$/s);
    expect(evaluate(inPage(fn, twice, 'n='), { n: 2 })).toBe('n=4');
  });
});
