// react-test-renderer runs a React tree in plain Node, without react-native installed.
/* eslint-disable @typescript-eslint/no-deprecated */
import { surfaceEvent, SurfacePayload, surfaceQueryEvent } from '@targus/core';
import { act, createElement, Fragment, type ReactElement, type ReactNode } from 'react';
import { create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, vi } from 'vitest';

import { withTargus } from '../src/with-targus.ts';

// A phone with Storybook on it, whose native views are where a test puts them.

export const addonsStoreKey = '__STORYBOOK_ADDONS_PREVIEW';
export const screen = 852;

/** Where a view is, in points, when Storybook's container has a height. */
interface Frame {
  readonly y?: number;
  readonly h: number;
  readonly x?: number;
  readonly w?: number;
}
type Layout = Frame | ((height: number) => Frame);

/** A native view with a place on the screen. */
export function view(name: string, frame: Layout, props: object = {}, ...children: ReactNode[]) {
  return createElement(name, { ...props, frame }, ...children);
}
export const box = (frame: Layout, props: object = {}, ...children: ReactNode[]) =>
  view('RCTView', frame, props, ...children);
const fill = (height: number): Frame => ({ h: height });
export const list = (frame: Layout, content: number, props: object = {}) =>
  view('RCTScrollView', frame, props, view('RCTScrollContentView', { h: content }));

/** The phone, as a test finds it. */
export const phone = {
  /** What the app was asked to do to its native views. */
  calls: [] as unknown[][],
  /** The opacity its views were given, by their `testID` or their name. */
  opacity: {} as Record<string, number>,
  listeners: new Map<string, (payload?: unknown) => void>(),
  sent: [] as { readonly event: string; readonly payload: unknown }[],
};
/** Storybook's container, as it was last changed. */
let native = { minHeight: 0, translateY: 0 };
let renderer: ReactTestRenderer | undefined;

interface NativeView {
  readonly type: string;
  readonly props: { readonly frame?: Layout; readonly testID?: string };
  readonly isFixed: boolean;
}

/** Give every native view the handle React Native's renderer gives it. */
function attach(): void {
  const visit = (instance: ReactTestInstance, isFixed: boolean): void => {
    const { type, props } = instance;
    const fixed = isFixed && props.testID === undefined;
    if (typeof type === 'string') {
      const host: unknown = Reflect.get(instance, '_fiber');
      const stateNode = Reflect.get(host as object, 'stateNode') as object;
      Reflect.set(stateNode, 'node', { type, props, isFixed: fixed || type.includes('Modal') });
    }
    for (const child of instance.children) {
      if (typeof child !== 'string') visit(child, fixed);
    }
  };
  if (renderer !== undefined) visit(renderer.root, true);
}

export const fabric = {
  measure: (node: NativeView, answer: (...numbers: number[]) => void) => {
    const { frame = { h: 0 } } = node.props;
    const height = Math.max(screen, native.minHeight);
    const { x = 0, y = 0, w = 393, h } = typeof frame === 'function' ? frame(height) : frame;
    answer(0, 0, w, h, x, y - (node.isFixed ? 0 : native.translateY));
  },
  setNativeProps: (
    { props: { testID = '' } }: NativeView,
    change: { opacity: number } | { minHeight: number; transform: [{ translateY: number }] },
  ) => {
    if ('opacity' in change) {
      phone.opacity[testID] = change.opacity;
      return;
    }
    const { minHeight, transform } = change;
    phone.calls.push(['setNativeProps', testID, minHeight, transform[0].translateY]);
    native = { minHeight, translateY: -transform[0].translateY };
  },
  dispatchCommand: (node: NativeView, command: string, args: unknown[]) => {
    phone.calls.push([command, node.type, ...args]);
  },
};

/** The app: its window, Storybook's two containers, and the story. */
export function app(storyId: string, story: ReactNode, containers = 2): ReactElement {
  const decorated = withTargus(() => createElement(Fragment, null, story), { id: storyId });
  const inside = (height: number): Frame => ({ y: 59, h: height - 93 });
  const inner = box(containers === 2 ? inside : fill, { testID: storyId }, decorated);
  return box({ h: screen }, {}, containers === 2 ? box(fill, { testID: storyId }, inner) : inner);
}

export async function render(element: ReactElement): Promise<void> {
  await act(() => {
    if (renderer === undefined) renderer = create(element);
    else renderer.update(element);
    return Promise.resolve();
  });
  attach();
}

let requests = 0;

/** Ask as the CLI does, and read the answer with the CLI's own schema. */
export async function ask(storyId: string, height: number | null = null, offset = 0, more = {}) {
  requests += 1;
  const requestId = requests;
  phone.listeners.get(surfaceQueryEvent)?.({ requestId, storyId, height, offset, ...more });
  await vi.waitFor(() => {
    expect(phone.sent.at(-1)?.payload).toMatchObject({ requestId });
  });
  expect(phone.sent.at(-1)?.event).toBe(surfaceEvent);
  return SurfacePayload.parse(phone.sent.at(-1)?.payload).answer;
}

export const seen = { lists: [], below: 0, above: 0, modal: null };

/** Start each test of the file on a phone of its own. */
export function usePhone(): void {
  beforeEach(() => {
    phone.calls = [];
    phone.opacity = {};
    native = { minHeight: 0, translateY: 0 };
    phone.listeners = new Map();
    phone.sent = [];
    renderer = undefined;
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
    Reflect.set(globalThis, 'nativeFabricUIManager', fabric);
    Reflect.set(globalThis, 'requestAnimationFrame', (callback: () => void) =>
      setImmediate(callback),
    );
    const channel = {
      emit: (event: string, payload: unknown) => phone.sent.push({ event, payload }),
      on: (event: string, listener: (payload?: unknown) => void) =>
        phone.listeners.set(event, listener),
    };
    Reflect.set(globalThis, addonsStoreKey, { getChannel: () => channel });
  });

  afterEach(async () => {
    await act(() => {
      renderer?.unmount();
      return Promise.resolve();
    });
    for (const key of [addonsStoreKey, 'nativeFabricUIManager', 'requestAnimationFrame']) {
      Reflect.deleteProperty(globalThis, key);
    }
  });
}
