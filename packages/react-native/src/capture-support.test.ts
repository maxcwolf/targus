// react-test-renderer runs a React tree in plain Node, without react-native installed.
/* eslint-disable @typescript-eslint/no-deprecated */
import { act, createElement, useState, type ReactElement } from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The part of `withTargus` that runs only in an app the CLI launched, with `-targus 1` (ADR 0062).

const addonsStoreKey = '__STORYBOOK_ADDONS_PREVIEW';

/** React Native's native modules, as the app sees them. */
function nativeModules() {
  return {
    SettingsManager: { getConstants: () => ({ settings: { targus: '1' } }) },
    AlertManager: { alertWithArgs: vi.fn(() => 'alert') },
    ActionSheetManager: {
      showActionSheetWithOptions: vi.fn(),
      showShareActionSheetWithOptions: vi.fn(),
    },
    ImageLoader: {
      getSizeWithHeaders: vi.fn<(uri: string, headers: unknown) => Promise<unknown>>(() =>
        Promise.resolve({ width: 1, height: 1 }),
      ),
    },
  };
}

let sent: { readonly event: string; readonly payload: unknown }[] = [];
let listeners: Map<string, (payload?: unknown) => void>;
let modules: ReturnType<typeof nativeModules>;

/** A new copy of the decorator, which looks at the launch arguments once. */
async function withTargus() {
  vi.resetModules();
  return (await import('./with-targus.ts')).withTargus;
}

async function render(element: ReactElement): Promise<ReactTestRenderer> {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(element);
    return Promise.resolve();
  });
  if (renderer === undefined) throw new Error('renderer was not created');
  return renderer;
}

/** Let promises and effects that are due run. */
const flush = () => act(() => Promise.resolve());

const events = () => sent.map(({ event }) => event);

beforeEach(() => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  sent = [];
  listeners = new Map();
  modules = nativeModules();
  const channel = {
    emit: (event: string, payload: unknown) => {
      // Those are sent with every story, and tested in drawn-settings.test.ts.
      if (!['targus/ready', 'targus/settings'].includes(event)) sent.push({ event, payload });
    },
    on: (event: string, listener: (payload?: unknown) => void) => listeners.set(event, listener),
  };
  Reflect.set(globalThis, 'nativeModuleProxy', modules);
  Reflect.set(globalThis, addonsStoreKey, { getChannel: () => channel });
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(globalThis, 'nativeModuleProxy');
  Reflect.deleteProperty(globalThis, addonsStoreKey);
});

describe('withTargus asked whether the story animates', () => {
  const ask = () => {
    listeners.get('targus/isAnimating')?.();
    return sent.at(-1);
  };

  it.each<[string, string, object, boolean]>([
    ['a spinner', 'RCTActivityIndicatorView', { animating: true }, true],
    ['a spinner that says nothing', 'RNCActivityIndicatorView', {}, true],
    ['a stopped spinner', 'RCTActivityIndicatorView', { animating: false }, false],
    ['a list that refreshes', 'PullToRefreshView', { refreshing: true }, true],
    ['a list that refreshes, before Fabric', 'RCTRefreshControl', { refreshing: true }, true],
    ['a list that could refresh', 'PullToRefreshView', { refreshing: false }, false],
    ['a plain view', 'RCTView', {}, false],
  ])('answers for %s', async (_, name, props, animating) => {
    const decorate = await withTargus();
    await render(decorate(() => createElement(name, props), { id: 'a--b' }));

    expect(ask()).toEqual({ event: 'targus/animating', payload: { animating } });
  });

  it('answers for the story on screen now, not one that has gone', async () => {
    const decorate = await withTargus();
    const spinner = () => createElement('RCTActivityIndicatorView');
    const renderer = await render(decorate(spinner, { id: 'a--b' }));
    await act(() => {
      renderer.unmount();
      return Promise.resolve();
    });

    expect(ask()).toEqual({ event: 'targus/animating', payload: { animating: false } });
  });
});

/** What the CLI sends to select a story. */
const select = (storyId: string) => listeners.get('setCurrentStory')?.({ storyId });

const alert = (title: string): unknown =>
  Reflect.apply(modules.AlertManager.alertWithArgs, null, [{ title }]);

describe('withTargus when the app opens a native dialog', () => {
  it('tells the CLI, and opens it as usual', async () => {
    const { alertWithArgs } = modules.AlertManager;
    const decorate = await withTargus();
    await render(decorate(() => null, { id: 'a--b' }));
    select('a--c');
    await render(decorate(() => null, { id: 'a--c' }));
    sent = [];

    expect(alert('Hi')).toBe('alert');
    modules.ActionSheetManager.showActionSheetWithOptions();
    modules.ActionSheetManager.showShareActionSheetWithOptions();

    expect(alertWithArgs).toHaveBeenCalledExactlyOnceWith({ title: 'Hi' });
    expect(events()).toEqual(Array(3).fill('targus/nativeDialog'));
  });
});

describe('withTargus when the app opens a native dialog by itself, or cannot', () => {
  it('holds back the dialog of the story the app starts with until that one is selected', async () => {
    const { alertWithArgs } = modules.AlertManager;
    const decorate = await withTargus();
    await render(decorate(() => null, { id: 'a--b' }));
    alert('early');
    expect(alertWithArgs).not.toHaveBeenCalled();
    expect(events()).toEqual(['targus/storyParameters']);

    select('a--b');
    select('a--b');

    expect(alertWithArgs).toHaveBeenCalledExactlyOnceWith({ title: 'early' });
    expect(events()).toEqual(['targus/storyParameters', 'targus/nativeDialog']);
  });

  it('drops it when another story is selected, which it would cover', async () => {
    const { alertWithArgs } = modules.AlertManager;
    const decorate = await withTargus();
    await render(decorate(() => null, { id: 'a--b' }));
    alert('early');

    select('a--c');
    select('a--b');

    expect(alertWithArgs).not.toHaveBeenCalled();
    expect(events()).toEqual(['targus/storyParameters']);
  });

  it('leaves a module alone that cannot be changed', async () => {
    const set = (): never => {
      throw new TypeError('Cannot assign to property on HostObject');
    };
    Reflect.set(modules, 'AlertManager', new Proxy(modules.AlertManager, { set }));
    const decorate = await withTargus();

    await render(decorate(() => null, { id: 'a--b' }));

    expect(events()).toEqual(['targus/storyParameters']);
  });

  it('does without a module the app does not have', async () => {
    Reflect.deleteProperty(modules, 'ActionSheetManager');
    const decorate = await withTargus();

    await render(decorate(() => null, { id: 'a--b' }));

    expect(events()).toEqual(['targus/storyParameters']);
  });
});

const image = (source: unknown) => () => createElement('RCTImageView', { source });
const getSizeWithHeaders = () => modules.ImageLoader.getSizeWithHeaders;

/** Have the next image load only when the returned function is called. */
function holdImage(): () => void {
  let arrive = (): void => undefined;
  getSizeWithHeaders().mockReturnValueOnce(
    new Promise((resolve) => {
      arrive = () => {
        resolve({});
      };
    }),
  );
  return () => {
    arrive();
  };
}

describe('withTargus with remote images', () => {
  it('says that it is there before the images have loaded', async () => {
    const emit = vi.fn();
    Reflect.set(globalThis, addonsStoreKey, { getChannel: () => ({ emit, on: vi.fn() }) });
    holdImage();
    const decorate = await withTargus();
    await render(decorate(image({ uri: 'https://example.org/a.png' }), { id: 'a--b' }));

    const told = emit.mock.calls.map(([event]: unknown[]) => event);
    expect(told).toEqual(['targus/ready', 'targus/settings']);
  });

  it('reports the story once its images have loaded', async () => {
    const arrive = holdImage();
    const source = [{ uri: 'https://example.org/a.png', headers: { cookie: 'a' } }];
    const decorate = await withTargus();
    await render(decorate(image(source), { id: 'a--b' }));
    expect(events()).toEqual([]);

    arrive();
    await flush();

    expect(getSizeWithHeaders()).toHaveBeenCalledExactlyOnceWith('https://example.org/a.png', {
      cookie: 'a',
    });
    expect(events()).toEqual(['targus/storyParameters']);
    expect(sent[0]?.payload).not.toHaveProperty('missingImages');
  });

  it('reports at once when no image comes over the network', async () => {
    const decorate = await withTargus();
    await render(decorate(image([{ uri: 'file:///a.png' }, null]), { id: 'a--b' }));

    expect(getSizeWithHeaders()).not.toHaveBeenCalled();
    expect(events()).toEqual(['targus/storyParameters']);
  });

  it('reports a story whose image cannot load, and says so', async () => {
    getSizeWithHeaders().mockRejectedValue(new Error('404'));
    const decorate = await withTargus();
    await render(decorate(image({ uri: 'http://example.org/a.png' }), { id: 'a--b' }));
    await flush();

    expect(sent).toMatchObject([{ payload: { missingImages: 1 } }]);
  });
});

describe('withTargus with an image that takes its time', () => {
  it('waits for an image that shows up while it waits', async () => {
    let showMore = (): void => undefined;
    getSizeWithHeaders().mockImplementationOnce(() => {
      showMore();
      return Promise.resolve({});
    });
    const decorate = await withTargus();
    function Gallery(): ReactElement {
      const [count, setCount] = useState(1);
      showMore = () => {
        setCount(2);
      };
      const images = ['a', 'b'].slice(0, count);
      return createElement(
        'RCTView',
        null,
        ...images.map((name) => createElement(image({ uri: `https://example.org/${name}.png` }))),
      );
    }
    await render(decorate(Gallery, { id: 'a--b' }));
    await flush();

    expect(getSizeWithHeaders().mock.calls.map(([uri]) => uri)).toEqual([
      'https://example.org/a.png',
      'https://example.org/b.png',
    ]);
    expect(events()).toEqual(['targus/storyParameters']);
  });

  it('gives up on an image that never comes, and counts it', async () => {
    getSizeWithHeaders().mockReturnValueOnce(new Promise(() => undefined));
    const decorate = await withTargus();
    vi.useFakeTimers();
    const source = ['a', 'b'].map((name) => ({ uri: `https://example.org/${name}.png` }));
    await render(decorate(image(source), { id: 'a--b' }));

    await act(() => vi.advanceTimersByTimeAsync(5000));

    expect(sent).toMatchObject([{ payload: { missingImages: 1 } }]);
  });
});

describe('withTargus when its images are of no use', () => {
  it('does not report a story that has gone while its image loaded', async () => {
    const arrive = holdImage();
    const decorate = await withTargus();
    const story = decorate(image({ uri: 'https://example.org/a.png' }), { id: 'a--b' });
    const renderer = await render(story);
    await act(() => {
      renderer.unmount();
      return Promise.resolve();
    });

    arrive();
    await flush();

    expect(events()).toEqual([]);
  });

  it('does without an image loader it can ask', async () => {
    Reflect.set(modules, 'ImageLoader', {});
    const decorate = await withTargus();
    await render(decorate(image({ uri: 'https://example.org/a.png' }), { id: 'a--b' }));
    await flush();

    expect(events()).toEqual(['targus/storyParameters']);
  });
});

describe('withTargus in the globals of a mode', () => {
  it('mounts the story anew when they change, so that it reports again', async () => {
    const decorate = await withTargus();
    let mounts = 0;
    function Story(): null {
      useState(() => (mounts += 1));
      return null;
    }
    const at = (theme: string) => decorate(Story, { id: 'a--b', globals: { theme } });
    const renderer = await render(at('light'));

    await act(() => {
      renderer.update(at('light'));
      return Promise.resolve();
    });
    expect(mounts).toBe(1);
    await act(() => {
      renderer.update(at('dark'));
      return Promise.resolve();
    });

    expect(mounts).toBe(2);
    expect(events()).toEqual(['targus/storyParameters', 'targus/storyParameters']);
  });

  it('does nothing of all this when nobody captures', async () => {
    Reflect.deleteProperty(modules, 'SettingsManager');
    const decorate = await withTargus();
    const spinner = () => createElement('RCTActivityIndicatorView');
    await render(decorate(spinner, { id: 'a--b', globals: { theme: 'dark' } }));

    expect(decorate(spinner, { id: 'a--b', globals: { theme: 'dark' } }).key).toBeNull();
    expect([...listeners.keys()]).toEqual(['targus/capture', 'targus/surface']);
    modules.AlertManager.alertWithArgs();
    expect(events()).toEqual(['targus/storyParameters']);
  });

  it('works on a channel that cannot be listened to, and before there is one', async () => {
    const emit = vi.fn();
    Reflect.set(globalThis, addonsStoreKey, { getChannel: () => ({ emit }) });
    const decorate = await withTargus();
    await render(decorate(() => null, { id: 'a--b' }));
    expect(emit).toHaveBeenCalledWith('targus/storyParameters', { storyId: 'a--b', surface: true });

    Reflect.deleteProperty(globalThis, addonsStoreKey);
    expect(() => {
      modules.AlertManager.alertWithArgs();
      decorate(() => null, { id: 'a--c' });
    }).not.toThrow();
  });
});
