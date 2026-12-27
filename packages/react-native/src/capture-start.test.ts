// react-test-renderer runs a React tree in plain Node, without react-native installed.
/* eslint-disable @typescript-eslint/no-deprecated */
import { act, createElement, useState, type ReactElement } from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Android hands an app no launch argument, so there the CLI says over the channel, once the first
// story is on screen, that this is a capture (ADR 0072).

const addonsStoreKey = '__STORYBOOK_ADDONS_PREVIEW';

let sent: string[];
let listeners: Map<string, (payload?: unknown) => void>;
/** Native modules of React Native on Android, as the app sees them. */
const nativeModules = () => ({
  DialogManagerAndroid: { showAlert: vi.fn() },
  ShareModule: { share: vi.fn() },
  ImageLoader: { getSizeWithHeaders: vi.fn() },
});
let modules: ReturnType<typeof nativeModules>;

async function withTargus() {
  vi.resetModules();
  return (await import('./with-targus.ts')).withTargus;
}

/** Draw `element`, in place of what `renderer` shows. */
async function draw(element: ReactElement, renderer?: ReactTestRenderer) {
  let drawn = renderer;
  await act(() => {
    if (drawn === undefined) drawn = create(element);
    else drawn.update(element);
    return Promise.resolve();
  });
  return drawn;
}

const say = (event: string, payload?: unknown) =>
  act(() => {
    listeners.get(event)?.(payload);
    return Promise.resolve();
  });

beforeEach(() => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  sent = [];
  listeners = new Map();
  modules = nativeModules();
  const channel = {
    emit: (event: string) => sent.push(event),
    on: (event: string, listener: (payload?: unknown) => void) => listeners.set(event, listener),
  };
  Reflect.set(globalThis, 'nativeModuleProxy', modules);
  Reflect.set(globalThis, addonsStoreKey, { getChannel: () => channel });
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'nativeModuleProxy');
  Reflect.deleteProperty(globalThis, addonsStoreKey);
});

describe('withTargus once the CLI has said that this is a capture', () => {
  it('says that it is ready, once, and answers the CLI from then on', async () => {
    const decorate = await withTargus();
    await draw(decorate(() => null, { id: 'a--b' }));
    expect(sent).toEqual(['targus/storyParameters']);

    await say('targus/capture');
    await draw(decorate(() => null, { id: 'a--c' }));
    await say('targus/isAnimating');

    expect(sent.filter((event) => event === 'targus/ready')).toHaveLength(1);
    expect(sent.at(-1)).toBe('targus/animating');
  });

  it('mounts the story anew the next time it is drawn, and then for each mode', async () => {
    const decorate = await withTargus();
    let mounts = 0;
    function Story(): null {
      useState(() => (mounts += 1));
      return null;
    }
    const at = (theme: string) => decorate(Story, { id: 'a--b', globals: { theme } });
    const renderer = await draw(at('light'));
    await draw(at('dark'), renderer);
    expect(mounts).toBe(1);

    await say('targus/capture');
    await draw(at('dark'), renderer);
    expect(mounts).toBe(2);
    await draw(at('light'), renderer);
    expect(mounts).toBe(3);
  });
});

describe('withTargus, told of a capture, on a story after that', () => {
  it('waits for remote images', async () => {
    let arrive = (): void => undefined;
    const loading = new Promise<void>((resolve) => (arrive = resolve));
    modules.ImageLoader.getSizeWithHeaders.mockReturnValue(loading);
    const source = [{ uri: 'https://example.org/a.png' }];
    const decorate = await withTargus();
    await draw(decorate(() => null, { id: 'a--b' }));
    await say('targus/capture');
    sent = [];

    await draw(decorate(() => createElement('RCTImageView', { source }), { id: 'a--c' }));
    expect(sent).not.toContain('targus/storyParameters');
    await act(async () => {
      arrive();
      await loading;
    });

    expect(sent).toContain('targus/storyParameters');
  });

  it.each([
    ['an alert', () => modules.DialogManagerAndroid.showAlert, 'DialogManagerAndroid', 'showAlert'],
    ['a share sheet', () => modules.ShareModule.share, 'ShareModule', 'share'],
  ] as const)('tells of %s of Android, which opens as usual', async (_, opener, name, method) => {
    const open = opener();
    const decorate = await withTargus();
    await draw(decorate(() => null, { id: 'a--b' }));
    await say('targus/capture');
    await say('setCurrentStory', { storyId: 'a--b' });
    sent = [];

    (Reflect.get(modules[name], method) as () => void)();

    expect(open).toHaveBeenCalledOnce();
    expect(sent).toEqual(['targus/nativeDialog']);
  });
});
