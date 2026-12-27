// react-test-renderer runs a React tree in plain Node, without react-native installed.
/* eslint-disable @typescript-eslint/no-deprecated */
import { act, useState, type ComponentType, type ReactElement, type ReactNode } from 'react';
import { create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, vi } from 'vitest';

import type { TargusDecorator } from '../src/with-targus.ts';

// An app that targus launched, without React Native: what a test needs to change the device under
// `withTargus`, and to be the CLI.

const addonsStoreKey = '__STORYBOOK_ADDONS_PREVIEW';
export const emitterKey = '__rctDeviceEventEmitter';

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

export const dimensions = (fontScale: number) => ({ window: { width: 1, fontScale } });

function createApp() {
  /** What the native module behind `Appearance` was told, and asked to tell. */
  const set: string[] = [];
  const listenedTo: string[] = [];
  const appearance = {
    getColorScheme: () => 'light',
    setColorScheme: (scheme: string) => void set.push(scheme),
    addListener: (event: string) => void listenedTo.push(event),
  };
  return {
    /** What the CLI is told: the settings as they are, and anything else by a word. */
    log: [] as unknown[],
    /** Every event it sends to the CLI, with its payload. */
    sent: [] as [event: string, payload: unknown][],
    channelListeners: new Map<string, Listener>(),
    emitter: createEmitter(),
    appearance,
    set,
    listenedTo,
    /** Its native modules. */
    modules: {
      SettingsManager: { getConstants: () => ({ settings: { targus: '1' } }) },
      Appearance: appearance,
      DeviceInfo: { getConstants: () => ({ Dimensions: dimensions(1) }) },
    } as Record<string, unknown>,
  };
}

/** The app of the test that runs. */
export let app = createApp();

let withTargus: TargusDecorator;

/** Load a new copy of the decorator, as an app started by targus does. */
export async function load(): Promise<void> {
  vi.resetModules();
  ({ withTargus } = await import('../src/with-targus.ts'));
}

export const decorated = (Story: ComponentType, id = 'a--b', globals?: unknown): ReactElement =>
  withTargus(Story, { id, globals });

export async function render(story: ReactElement): Promise<ReactTestRenderer> {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(story);
    return Promise.resolve();
  });
  if (renderer === undefined) throw new Error('renderer was not created');
  return renderer;
}

export async function mount(Story: ComponentType): Promise<ReactTestRenderer> {
  await load();
  return render(decorated(Story));
}

/** The device changes, and React Native says so. */
export const deviceSays = (event: string, payload: unknown) =>
  act(() => {
    app.emitter.emit(event, payload);
    return Promise.resolve();
  });

beforeEach(() => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  app = createApp();
  const { channelListeners, emitter, modules } = app;
  const channel = {
    emit: (event: string, payload: unknown) => {
      app.sent.push([event, payload]);
      if (event === 'targus/settings') app.log.push(payload);
      if (event === 'targus/storyError') app.log.push('error');
      if (event === 'targus/remounting') app.log.push('remounting');
      if (event === 'targus/storyParameters') app.log.push('mounted');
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

export const rerender = (renderer: ReactTestRenderer, story: ReactElement) =>
  act(() => {
    renderer.update(story);
    return Promise.resolve();
  });

/** What Storybook does before it renders another story, with its `beforeEach` in between. */
export function enterStory(id: string, beforeEach: () => void = () => undefined): void {
  app.channelListeners.get('setCurrentStory')?.({ storyId: id });
  const enter = (newPhase: string) =>
    app.channelListeners.get('storyRenderPhaseChanged')?.({ storyId: id, newPhase });
  enter('loading');
  beforeEach();
  enter('rendering');
}

/** Storybook is told to render the story from the start, and then hands it its context again. */
export async function forceRemount(
  renderer: ReactTestRenderer,
  Story: ComponentType,
  id = 'a--b',
): Promise<void> {
  await act(() => {
    app.channelListeners.get('forceRemount')?.({ storyId: id });
    return Promise.resolve();
  });
  await rerender(renderer, decorated(Story, id));
}

/** Storybook is told to show another story; `beforeEach` is what it does before it renders that. */
export async function select(
  renderer: ReactTestRenderer,
  id: string,
  Story: ComponentType = () => null,
  beforeEach?: () => void,
): Promise<void> {
  await act(() => {
    enterStory(id, beforeEach);
    renderer.update(decorated(Story, id));
    return Promise.resolve();
  });
}

/** A story that counts how often it was mounted. */
export function createCounter() {
  const counter = {
    mounts: 0,
    Story: (): ReactNode => {
      useState(() => (counter.mounts += 1));
      return null;
    },
  };
  return counter;
}
