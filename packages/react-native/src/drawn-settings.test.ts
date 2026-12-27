// react-test-renderer runs a React tree in plain Node, without react-native installed.
/* eslint-disable @typescript-eslint/no-deprecated */
import { act, useEffect, useState, type ComponentType } from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// What the CLI hears of the device's settings, which it changes while the app runs (ADR 0065).

const addonsStoreKey = '__STORYBOOK_ADDONS_PREVIEW';
const emitterKey = '__rctDeviceEventEmitter';

type Listener = (payload?: unknown) => void;

/** React Native's `DeviceEventEmitter`, and its `useWindowDimensions` built on it. */
function createEmitter() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    addListener(event: string, listener: Listener): void {
      listeners.set(event, (listeners.get(event) ?? new Set()).add(listener));
    },
    emit(event: string, payload: unknown): void {
      for (const listener of listeners.get(event) ?? []) listener(payload);
    },
  };
}

const dimensions = (fontScale: number) => ({ window: { width: 1, fontScale } });

let log: unknown[];
let channelListeners: Map<string, Listener>;
let emitter: ReturnType<typeof createEmitter>;
let appearance: { getColorScheme: () => string; addListener: ReturnType<typeof vi.fn> };
let modules: Record<string, unknown>;

/** Mount `Story` under a new copy of the decorator, as an app started by targus does. */
async function mount(Story: ComponentType, id = 'a--b'): Promise<ReactTestRenderer> {
  vi.resetModules();
  const { withTargus } = await import('./with-targus.ts');
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(withTargus(Story, { id }));
    return Promise.resolve();
  });
  if (renderer === undefined) throw new Error('renderer was not created');
  return renderer;
}

/** The device changes, and React Native says so. */
const deviceSays = (event: string, payload: unknown) =>
  act(() => {
    emitter.emit(event, payload);
    return Promise.resolve();
  });

beforeEach(() => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  log = [];
  channelListeners = new Map();
  emitter = createEmitter();
  appearance = { getColorScheme: () => 'light', addListener: vi.fn() };
  modules = {
    SettingsManager: { getConstants: () => ({ settings: { targus: '1' } }) },
    Appearance: appearance,
    DeviceInfo: { getConstants: () => ({ Dimensions: dimensions(1) }) },
  };
  const channel = {
    emit: (event: string, payload: unknown) => {
      if (event === 'targus/settings') log.push(payload);
      if (event === 'targus/storyError') log.push('error');
      if (event === 'targus/storyParameters') log.push('mounted');
    },
    on: (event: string, listener: Listener) => channelListeners.set(event, listener),
  };
  Reflect.set(globalThis, 'nativeModuleProxy', modules);
  Reflect.set(globalThis, emitterKey, emitter);
  Reflect.set(globalThis, addonsStoreKey, { getChannel: () => channel });
});

afterEach(() => {
  for (const key of ['nativeModuleProxy', emitterKey, addonsStoreKey]) {
    Reflect.deleteProperty(globalThis, key);
  }
});

describe('withTargus on what a story is drawn in', () => {
  it('says it with each story, and again when the device has changed', async () => {
    await mount(() => null);
    expect(log).toEqual(['mounted', { appearance: 'light', fontScale: 1 }]);
    // Else React Native's native module sends nothing in an app that never asks for the scheme.
    expect(appearance.addListener).toHaveBeenCalledWith('appearanceChanged');

    await deviceSays('appearanceChanged', { colorScheme: 'dark' });
    await deviceSays('didUpdateDimensions', dimensions(3.571));

    expect(log.slice(2)).toEqual([
      { appearance: 'dark', fontScale: 1 },
      { appearance: 'dark', fontScale: 3.571 },
    ]);
  });

  it('says it only after the story has drawn the change', async () => {
    function Story(): null {
      const [scale, setScale] = useState(1);
      useEffect(() => {
        emitter.addListener('didUpdateDimensions', (event) => {
          setScale((event as ReturnType<typeof dimensions>).window.fontScale);
        });
      }, []);
      useEffect(() => {
        log.push(`drawn at ${scale}`);
      }, [scale]);
      return null;
    }
    await mount(Story);
    log = [];

    await deviceSays('didUpdateDimensions', dimensions(2));

    expect(log).toEqual(['drawn at 2', { appearance: 'light', fontScale: 2 }]);
  });

  it('does not render the story for it', async () => {
    let renders = 0;
    await mount(() => {
      renders += 1;
      return null;
    });

    await deviceSays('appearanceChanged', { colorScheme: 'dark' });

    expect(renders).toBe(1);
  });
});

describe('withTargus where it has nothing to say of that', () => {
  it('says that it cannot tell, in an app that keeps this elsewhere', async () => {
    modules = { SettingsManager: modules.SettingsManager };
    Reflect.set(globalThis, 'nativeModuleProxy', modules);
    Reflect.deleteProperty(globalThis, emitterKey);

    await mount(() => null);

    expect(log).toEqual(['mounted', { appearance: null, fontScale: null }]);
  });

  it('says nothing when nobody captures', async () => {
    Reflect.deleteProperty(modules, 'SettingsManager');

    const renderer = await mount(() => null);
    await act(() => {
      renderer.unmount();
      return Promise.resolve();
    });

    expect(log).toEqual(['mounted']);
    expect(appearance.addListener).not.toHaveBeenCalled();
  });
});

describe('withTargus when Storybook remounts a story', () => {
  const remount = () =>
    act(() => {
      channelListeners.get('forceRemount')?.();
      return Promise.resolve();
    });

  it('gives a story that threw another chance, and reports what it does with it', async () => {
    let isBroken = true;
    await mount(() => {
      if (isBroken) throw new Error('cannot lay out');
      return null;
    });
    await remount();
    isBroken = false;
    await remount();

    expect(log.filter((entry) => typeof entry === 'string')).toEqual(['error', 'error', 'mounted']);
  });

  it('leaves a story alone that did not throw, or is gone', async () => {
    const renderer = await mount(() => null);
    await remount();
    expect(log.filter((entry) => entry === 'mounted')).toHaveLength(1);

    const broken = await mount(() => {
      throw new Error('boom');
    });
    await act(() => {
      broken.unmount();
      renderer.unmount();
      return Promise.resolve();
    });
    await remount();
    expect(log.filter((entry) => entry === 'error')).toHaveLength(1);
  });
});
