// react-test-renderer runs a React tree in plain Node, without react-native installed.
/* eslint-disable @typescript-eslint/no-deprecated */
import { createElement, useEffect, useLayoutEffect, type ReactElement } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';

import {
  app,
  decorated,
  deviceSays,
  dimensions,
  enterStory,
  load,
  render,
  rerender,
} from '../test/captured-app.ts';

// A decorator that stands after `withTargus` is outside it: it stays mounted while `withTargus`
// mounts the story anew, so what it has set would not be set again (ADR 0065).

const setScheme = (scheme: string): void => {
  app.appearance.setColorScheme(scheme);
};
const inForce = () => app.set.at(-1);

interface OuterProps {
  readonly theme: string;
  readonly story: ReactElement;
}

/** Decorators as projects write them: each sets its theme when it mounts and when that changes. */
const outer = {
  'an effect': ({ theme, story }: OuterProps) => {
    useEffect(() => {
      setScheme(theme);
    }, [theme]);
    return story;
  },
  'a layout effect': ({ theme, story }: OuterProps) => {
    useLayoutEffect(() => {
      setScheme(theme);
    }, [theme]);
    return story;
  },
  'an effect that cleans up': ({ theme, story }: OuterProps) => {
    useEffect(() => {
      if (theme === 'light') return undefined;
      setScheme(theme);
      return () => {
        setScheme('unspecified');
      };
    }, [theme]);
    return story;
  },
};

/** A story that puts an appearance back as it goes. */
const CleansUp = (): null => {
  useEffect(
    () => () => {
      setScheme('light');
    },
    [],
  );
  return null;
};

type Outer = (props: OuterProps) => ReactElement;
interface Shown {
  readonly globals?: unknown;
  readonly id?: string;
  readonly Story?: () => null;
}

/** The story as Storybook renders it, with `Outer` around `withTargus`. */
function tree(Outer: Outer, theme: string, { globals = {}, id = 'a--b', Story }: Shown = {}) {
  const story = decorated(Story ?? (() => null), id, globals);
  return createElement(Outer, { key: id, theme, story });
}

async function show(Outer: Outer, theme: string, shown?: Shown): Promise<ReactTestRenderer> {
  await load();
  return render(tree(Outer, theme, shown));
}

const storybookSays = (event: string) => {
  app.channelListeners.get(event)?.({ storyId: 'a--b', globals: {} });
};

describe.each(Object.entries(outer))('a decorator after withTargus, in %s', (...at) => {
  const [, Outer] = at;

  it('keeps its appearance at another text size', async () => {
    await show(Outer, 'dark');
    expect(inForce()).toBe('dark');

    await deviceSays('didUpdateDimensions', dimensions(2));
    await deviceSays('didUpdateDimensions', dimensions(3));

    expect(inForce()).toBe('dark');
  });

  it('keeps it in other globals, and when the story is mounted anew', async () => {
    const renderer = await show(Outer, 'dark');

    storybookSays('updateGlobals');
    await rerender(renderer, tree(Outer, 'dark', { globals: { locale: 'fr' } }));
    expect(inForce()).toBe('dark');

    storybookSays('forceRemount');
    await rerender(renderer, tree(Outer, 'dark', { globals: { locale: 'fr' } }));
    expect(inForce()).toBe('dark');
  });

  it('keeps it when the story cleans up after itself', async () => {
    const renderer = await show(Outer, 'dark', { Story: CleansUp });

    await deviceSays('didUpdateDimensions', dimensions(2));
    expect(inForce()).toBe('dark');

    storybookSays('updateGlobals');
    await rerender(renderer, tree(Outer, 'dark', { globals: { locale: 'fr' }, Story: CleansUp }));
    expect(inForce()).toBe('dark');
  });

  it('says again that it is its own, which the CLI takes for gone when a story starts anew', async () => {
    const renderer = await show(Outer, 'dark');
    const own = { appearance: 'light', fontScale: 1, ownAppearance: true };

    app.log = [];
    storybookSays('updateGlobals');
    await rerender(renderer, tree(Outer, 'dark', { globals: { locale: 'fr' } }));
    expect(app.log).toContainEqual(own);

    app.log = [];
    storybookSays('forceRemount');
    await rerender(renderer, tree(Outer, 'dark', { globals: { locale: 'fr' } }));
    expect(app.log[0]).toBe('remounting');
    expect(app.log).toContainEqual(own);
  });

  it('can change it with the globals', async () => {
    const renderer = await show(Outer, 'dark');

    storybookSays('updateGlobals');
    await rerender(renderer, tree(Outer, 'light', { globals: { theme: 'light' } }));
    expect(inForce()).not.toBe('dark');

    storybookSays('forceRemount');
    await rerender(renderer, tree(Outer, 'light', { globals: { theme: 'light' } }));
    expect(inForce()).not.toBe('dark');
  });
});

describe.each(Object.entries(outer))('the end of a story in a decorator, in %s', (...at) => {
  const [, Outer] = at;

  it('does not keep it for the next story', async () => {
    const renderer = await show(Outer, 'dark');

    enterStory('a--c');
    await rerender(renderer, tree(Outer, 'light', { id: 'a--c' }));
    expect(inForce()).not.toBe('dark');
    await deviceSays('didUpdateDimensions', dimensions(2));
    expect(inForce()).not.toBe('dark');
  });

  it('does not keep it when the capture is done with the story', async () => {
    await show(Outer, 'dark');

    storybookSays('targus/takeDown');

    expect(inForce()).toBe('unspecified');
  });
});

describe('a story inside a decorator after withTargus', () => {
  it('still loses what it sets later on', async () => {
    await show(outer['an effect'], 'dark');
    setScheme('light');

    await deviceSays('didUpdateDimensions', dimensions(2));

    expect(inForce()).toBe('dark');
  });
});

describe('withTargus without a decorator outside it', () => {
  it.each([
    [
      'at once',
      (set: () => void) => {
        set();
      },
    ],
    ['after an await', (set: () => void) => void Promise.resolve().then(set)],
  ])('takes nothing that a story sets %s for that of one', async (_when, call) => {
    let mounts = 0;
    await load();
    await render(
      decorated(() => {
        useEffect(() => {
          mounts += 1;
          // Only the first time, to see what is put back for the second.
          if (mounts > 1) return;
          call(() => {
            setScheme('dark');
          });
        }, []);
        return null;
      }),
    );
    await deviceSays('didUpdateDimensions', dimensions(2));

    expect(app.set).toEqual(['dark', 'unspecified']);
  });
});
