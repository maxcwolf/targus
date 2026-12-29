import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  addonsStoreKey,
  app,
  ask,
  box,
  fabric,
  phone,
  render,
  screen,
  seen,
  usePhone,
  view,
} from '../test/surface-phone.ts';
import { withTargus } from './with-targus.ts';

usePhone();

describe('withTargus asked for the surface of a story', () => {
  it('says with each story that it answers, and touches nothing until it is asked', async () => {
    await render(app('a--b', box({ y: 59, h: 100 })));

    expect(phone.sent.at(-1)).toEqual({
      event: 'targus/storyParameters',
      payload: { storyId: 'a--b', surface: true },
    });
    expect(phone.calls).toEqual([]);
  });

  it('measures the window, the container and a story that fits, without changing it', async () => {
    await render(app('a--b', box({ y: 59, h: 100 })));

    expect(await ask('a--b')).toEqual({
      window: { width: 393, height: screen },
      container: { y: 0, width: 393, height: screen },
      ...seen,
    });
    expect(phone.calls).toEqual([]);
  });

  it('grows the outer container and moves it up, with the text inputs blurred', async () => {
    const input = view('RCTSinglelineTextInputView', { y: 59, h: 50 });
    await render(
      app(
        'a--b',
        box((height) => ({ y: 59, h: height }), {}, input),
      ),
    );

    expect(await ask('a--b', 1200, 300)).toMatchObject({
      container: { y: 0, height: 1200 },
      below: 93,
    });
    expect(phone.calls).toEqual([
      ['blur', 'RCTSinglelineTextInputView'],
      ['setNativeProps', 'a--b', 1200, -300],
    ]);
  });
});

describe('withTargus asked for the surface again', () => {
  it('only measures when asked for the same', async () => {
    await render(app('a--b', box({ y: 59, h: 900 })));
    await ask('a--b', 1200);
    phone.calls = [];

    expect(await ask('a--b', 1200)).toMatchObject({ container: { height: 1200 } });
    expect(phone.calls).toEqual([]);
  });

  it('puts the container back when asked for its own height', async () => {
    await render(app('a--b', box({ y: 59, h: 900 })));
    await ask('a--b', 1200, 100);
    phone.calls = [];

    expect(await ask('a--b')).toMatchObject({ container: { height: screen }, below: 141 });
    expect(phone.calls).toEqual([['setNativeProps', 'a--b', 0, 0]]);
  });

  it('puts it back when another story mounts, for a CLI that has gone', async () => {
    await render(app('a--b', box({ y: 59, h: 900 })));
    await ask('a--b', 1200);
    phone.calls = [];
    await render(app('a--c', box({ y: 59, h: 10 })));

    expect(phone.calls.map((call) => call.slice(2))).toEqual([[0, 0]]);
  });

  it('puts it back when asked to after the story has gone', async () => {
    await render(app('a--b', box({ y: 59, h: 900 })));
    await ask('a--b', 1200, 300);
    phone.calls = [];
    await render(box({ h: screen }));

    expect(await ask('a--b')).toMatchObject({ ofStory: true });
    expect(phone.calls.map((call) => call.slice(2))).toEqual([[0, 0]]);
  });

  it('works where Storybook has one container', async () => {
    await render(app('a--b', box({ h: 900 }), 1));

    expect(await ask('a--b')).toMatchObject({ below: 48 });
  });
});

describe('withTargus asked to wait for images', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'nativeModuleProxy');
  });

  it('answers once those that are in the story now have loaded', async () => {
    const asked: string[] = [];
    let arrive = (): void => undefined;
    const getSizeWithHeaders = (uri: string) => {
      asked.push(uri);
      return new Promise<void>((resolve) => {
        arrive = resolve;
      });
    };
    Reflect.set(globalThis, 'nativeModuleProxy', { ImageLoader: { getSizeWithHeaders } });
    const source = { uri: 'https://example.org/row.png' };
    await render(app('a--b', view('RCTImageView', { y: 59, h: 900 }, { source })));
    await ask('a--b', 1200);
    expect(asked).toEqual([]);

    const answers = phone.sent.length;
    const answer = ask('a--b', 1200, 0, { awaitImages: true });
    await vi.waitFor(() => {
      expect(asked).toEqual([source.uri]);
    });
    expect(phone.sent).toHaveLength(answers);
    arrive();

    expect(await answer).toMatchObject({ container: { height: 1200 } });
  });
});

describe('withTargus that cannot answer', () => {
  it('says that the app is not on the new architecture', async () => {
    Reflect.deleteProperty(globalThis, 'nativeFabricUIManager');
    await render(app('a--b', null));

    expect(await ask('a--b')).toEqual({
      error: "the app is not on React Native's new architecture",
      ofStory: false,
    });
  });

  it('says that there is no container, or no story', async () => {
    await render(
      box(
        { h: screen },
        {},
        withTargus(() => null, { id: 'a--b' }),
      ),
    );

    expect(await ask('a--b')).toEqual({
      error: "Storybook's story container was not found",
      ofStory: false,
    });
    expect(await ask('a--c')).toEqual({ error: 'the story is not on screen', ofStory: true });
  });

  it('answers with what went wrong', async () => {
    await render(app('a--b', null));
    const measure = (): never => {
      throw new Error('no such view');
    };
    Reflect.set(globalThis, 'nativeFabricUIManager', { ...fabric, measure });

    expect(await ask('a--b')).toEqual({ error: 'Error: no such view', ofStory: true });
  });

  it('answers nothing on a channel that cannot be listened to', async () => {
    const emit = vi.fn();
    Reflect.set(globalThis, addonsStoreKey, { getChannel: () => ({ emit }) });
    await render(app('a--b', null));

    expect(phone.listeners.size).toBe(0);
  });
});
