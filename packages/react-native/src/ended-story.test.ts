// react-test-renderer runs a React tree in plain Node, without react-native installed.
/* eslint-disable @typescript-eslint/no-deprecated */
import { createElement, useEffect, useLayoutEffect, useState, type ReactElement } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it } from 'vitest';

import {
  app,
  decorated,
  dimensions,
  enterStory,
  load,
  render as renderInAct,
} from '../test/captured-app.ts';

// Storybook says that a story is rendered before React is done with it, so the CLI can select the next
// one while the effects of the one before, and of the decorators around it, are still to run (ADR 0065).

// `act` would run them in one go. Without it React waits in between, as it does in an app.
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
async function render(story: ReactElement): Promise<ReactTestRenderer> {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  const renderer = await renderInAct(story);
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  return renderer;
}
async function rerender(renderer: ReactTestRenderer, story: ReactElement): Promise<void> {
  renderer.update(story);
  await settle();
}
async function resize(): Promise<void> {
  app.emitter.emit('didUpdateDimensions', dimensions(2));
  await settle();
}

const setScheme = (scheme: string): void => {
  app.appearance.setColorScheme(scheme);
};
const inForce = () => app.set.at(-1) ?? 'unspecified';

const updateGlobals = () => {
  app.channelListeners.get('updateGlobals')?.({ globals: {} });
};

interface OuterProps {
  readonly theme: string;
  readonly story: () => ReactElement;
}
type Outer = (props: OuterProps) => ReactElement | null;

/** Decorators outside `withTargus`, whose effects run again with another `theme`. */
const outer = {
  'an effect': ({ theme, story }: OuterProps) => {
    useEffect(() => {
      setScheme('dark');
    }, [theme]);
    return story();
  },
  'an effect that cleans up': ({ theme, story }: OuterProps) => {
    useEffect(() => {
      setScheme('dark');
      return () => {
        setScheme('light');
      };
    }, [theme]);
    return story();
  },
  'an effect of the first mount': ({ story }: OuterProps) => {
    useEffect(() => {
      setScheme('dark');
    }, []);
    return story();
  },
};

/** Calls `now` in a layout effect, so before the effects of the same commit. */
const Interrupts = ({ now }: { readonly now: () => void }): null => {
  useLayoutEffect(now);
  return null;
};

const nothing = (): void => undefined;
const plain = () =>
  createElement(
    'view',
    { key: 'a--c' },
    decorated(() => null, 'a--c'),
  );

/** `a--b` in `mode`, with `Around` around `withTargus`. */
const inMode = (Around: Outer, mode: string, now = nothing, Story: () => null = () => null) =>
  createElement(Around, {
    key: 'a--b',
    theme: mode,
    story: () =>
      createElement(
        'view',
        null,
        createElement(Interrupts, { now }),
        decorated(Story, 'a--b', { mode }),
      ),
  });

/** The CLI resets the globals, and selects the next story before the effects of this one. */
async function endEarly(Around: Outer, beforeEach?: () => void, Story?: () => null) {
  await load();
  const renderer = await render(inMode(Around, 'a', nothing, Story));
  expect(inForce()).toBe('dark');
  updateGlobals();
  const next = () => {
    enterStory('a--c', beforeEach);
  };
  await rerender(renderer, inMode(Around, 'none', next, Story));
  return renderer;
}

describe.each(Object.entries(outer))('a story in a decorator with %s that ends early', (...at) => {
  const [, Around] = at;

  it('leaves nothing to the next story, at any text size', async () => {
    const renderer = await endEarly(Around);
    expect(inForce()).toBe('unspecified');

    await rerender(renderer, plain());
    expect(inForce()).toBe('unspecified');
    await resize();
    expect(inForce()).toBe('unspecified');
  });

  it('leaves the next story what its beforeEach has set', async () => {
    const CleansUp = (): null => {
      useEffect(
        () => () => {
          setScheme('dark');
        },
        [],
      );
      return null;
    };
    const renderer = await endEarly(
      Around,
      () => {
        setScheme('light');
      },
      CleansUp,
    );
    expect(inForce()).toBe('light');

    await rerender(renderer, plain());
    await resize();
    expect(inForce()).toBe('light');
  });

  it('can be shown again after the next one', async () => {
    const renderer = await endEarly(Around);
    await rerender(renderer, plain());

    enterStory('a--b');
    await rerender(renderer, inMode(Around, 'a'));

    expect(inForce()).toBe('dark');
  });
});

describe.each(Object.entries(outer))('a story in a decorator with %s that ended', (...at) => {
  const [, Around] = at;

  it('leaves nothing when the text size changes before the next story is rendered', async () => {
    const renderer = await endEarly(Around);

    await resize();
    expect(inForce()).toBe('unspecified');
    await rerender(renderer, plain());
    expect(inForce()).toBe('unspecified');
  });

  it('leaves what the next beforeEach has set when the text size changes before that', async () => {
    const renderer = await endEarly(Around, () => {
      setScheme('light');
    });

    await resize();
    expect(inForce()).toBe('light');
    await rerender(renderer, plain());
    expect(inForce()).toBe('light');
  });
});

describe('a story whose next one never renders', () => {
  const Dark = (): null => {
    useEffect(() => {
      setScheme('dark');
    }, []);
    return null;
  };
  const tree = (key: string) => createElement('view', { key }, decorated(Dark));

  it('sets its appearance again when it is mounted anew', async () => {
    await load();
    const renderer = await render(tree('first'));
    enterStory('a--c');
    expect(inForce()).toBe('unspecified');

    enterStory('a--b');
    await rerender(renderer, tree('second'));

    expect(inForce()).toBe('dark');
  });

  it('gets back what it has set when it was mounted all along', async () => {
    await load();
    const renderer = await render(tree('first'));
    enterStory('a--c');
    enterStory('a--d');

    enterStory('a--b');
    await rerender(renderer, tree('first'));

    expect(inForce()).toBe('dark');
  });

  it('still sets nothing before Storybook comes back to it', async () => {
    await load();
    const renderer = await render(tree('first'));
    enterStory('a--c');

    await rerender(renderer, tree('second'));

    expect(inForce()).toBe('unspecified');
  });
});

/** As a theme provider that shows nothing until its fonts are there. */
const Loads: Outer = ({ theme, story }) => {
  const [isReady, setIsReady] = useState(false);
  useEffect(() => {
    void Promise.resolve().then(() => {
      setIsReady(true);
    });
  }, []);
  useEffect(() => {
    setScheme(theme);
  }, [theme]);
  return isReady ? story() : null;
};

describe('a decorator after withTargus that loads something first', () => {
  const tree = (mode = '') =>
    createElement(Loads, {
      key: 'a--c',
      theme: 'dark',
      story: () => decorated(() => null, 'a--c', { mode }),
    });

  async function show(): Promise<ReactTestRenderer> {
    await load();
    // One that cleans up, to see that this does not stand in the way.
    const Before = outer['an effect that cleans up'];
    const story = () => decorated(() => null);
    const renderer = await render(createElement(Before, { key: 'a--b', theme: '', story }));
    enterStory('a--c');
    await rerender(renderer, tree());
    expect(inForce()).toBe('dark');
    return renderer;
  }

  it('keeps its appearance at another text size, in other globals and in a new mount', async () => {
    const renderer = await show();

    await resize();
    expect(inForce()).toBe('dark');

    updateGlobals();
    await rerender(renderer, tree('b'));
    expect(inForce()).toBe('dark');

    app.channelListeners.get('forceRemount')?.({ storyId: 'a--c' });
    await rerender(renderer, tree('b'));
    expect(inForce()).toBe('dark');
  });

  it('does not keep it for the next story', async () => {
    const renderer = await show();

    enterStory('a--d');
    await rerender(
      renderer,
      createElement(
        'view',
        { key: 'a--d' },
        decorated(() => null, 'a--d'),
      ),
    );

    expect(inForce()).toBe('unspecified');
  });
});
