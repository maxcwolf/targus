// react-test-renderer runs a React tree in plain Node, without react-native installed.
/* eslint-disable @typescript-eslint/no-deprecated */
import { act, createElement, useEffect, useLayoutEffect } from 'react';
import type { ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import {
  app,
  decorated,
  deviceSays,
  dimensions,
  forceRemount,
  load,
  mount,
  render,
  select,
} from '../test/captured-app.ts';

// `Appearance.setColorScheme` during a capture, by the app and by its stories (ADR 0065).

/** What React Native's `Appearance.setColorScheme` does. */
const setScheme = (scheme: string): void => {
  app.appearance.setColorScheme(scheme);
};
const SetsDark = (): null => {
  useEffect(() => {
    setScheme('dark');
  }, []);
  return null;
};
const resize = (fontScale: number) => deviceSays('didUpdateDimensions', dimensions(fontScale));
const inForce = () => app.set.at(-1);
/** The last thing that the CLI was told of the settings. */
const isOwn = () => (app.log.at(-1) as { ownAppearance?: true }).ownAppearance === true;

describe('withTargus when a story sets the appearance of the app', () => {
  it('puts it back before the next story, the next globals and the next mount', async () => {
    const renderer = await mount(() => null);
    setScheme('dark');
    await select(renderer, 'a--c');
    setScheme('dark');
    app.channelListeners.get('updateGlobals')?.({ globals: {} });
    setScheme('light');
    await forceRemount(renderer, () => null, 'a--c');
    setScheme('light');
    await resize(2);

    expect(app.set).toEqual([
      ...['dark', 'unspecified', 'dark', 'unspecified'],
      ...['light', 'unspecified', 'light', 'unspecified'],
    ]);
  });

  it('puts back what the app itself had set before its first story', async () => {
    await load();
    setScheme('dark');
    const renderer = await render(decorated(() => null));
    setScheme('light');

    await select(renderer, 'a--c');

    expect(app.set).toEqual(['dark', 'light', 'dark']);
  });

  it('leaves it to the story that the app has opened by itself when that is selected', async () => {
    await mount(SetsDark);

    app.channelListeners.get('setCurrentStory')?.({ storyId: 'a--b' });
    // Storybook does nothing then. When it renders the story again, that is not mounted again.
    app.channelListeners.get('storyRenderPhaseChanged')?.({ storyId: 'a--b', newPhase: 'loading' });

    expect(app.set).toEqual(['dark']);
  });

  it('says while the appearance is of the choice of the story', async () => {
    const renderer = await mount(() => null);
    app.log = [];
    await act(() => {
      setScheme('dark');
      return Promise.resolve();
    });
    expect(app.log).toEqual([{ appearance: 'light', fontScale: 1, ownAppearance: true }]);

    await select(renderer, 'a--c');
    expect(isOwn()).toBe(false);
  });
});

/** Stories that set another appearance, and put back the usual one as they go. */
const restoring = {
  'an effect': () => {
    useEffect(() => {
      setScheme('dark');
      return () => {
        setScheme('light');
      };
    }, []);
    return null;
  },
  'a layout effect': () => {
    useLayoutEffect(() => {
      setScheme('dark');
      return () => {
        setScheme('light');
      };
    }, []);
    return null;
  },
};

describe.each(Object.entries(restoring))(
  'withTargus after a story that cleans up in %s',
  (...at) => {
    const [, Restores] = at;
    let renderer: ReactTestRenderer;
    const next = async (Story?: () => null, beforeEach?: () => void) => {
      renderer = await mount(Restores);
      await select(renderer, 'a--c', Story, beforeEach);
    };

    it('does not take that for the choice of the next story', async () => {
      await next();

      expect(inForce()).toBe('unspecified');
      expect(isOwn()).toBe(false);
    });

    it('keeps what the next one sets, whenever it does', async () => {
      await next(SetsDark);
      expect(inForce()).toBe('dark');

      await next(() => {
        useLayoutEffect(() => {
          setScheme('dark');
        }, []);
        return null;
      });
      expect(inForce()).toBe('dark');

      await next(undefined, () => {
        setScheme('dark');
      });
      expect(inForce()).toBe('dark');
      expect(isOwn()).toBe(true);
    });

    it('has the story in its own at another text size', async () => {
      await mount(Restores);
      await resize(2);

      expect(inForce()).toBe('dark');
      expect(isOwn()).toBe(true);
    });
  },
);

describe('withTargus at another text size', () => {
  it('keeps what a beforeEach has set, which Storybook does not call again', async () => {
    const renderer = await mount(() => null);
    const inDark = () => {
      setScheme('dark');
    };
    await select(renderer, 'a--c', () => null, inDark);
    setScheme('light');

    await resize(2);

    expect(inForce()).toBe('dark');
    expect(isOwn()).toBe(true);
  });
});

describe('withTargus around a decorator that sets the appearance as it renders', () => {
  it('keeps it, and has React complain of nothing', async () => {
    const InDark = (): null => {
      setScheme('dark');
      return null;
    };
    const renderer = await mount(() => createElement('RCTView'));
    const complain = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await select(renderer, 'a--c', InDark);

    expect(inForce()).toBe('dark');
    expect(isOwn()).toBe(true);
    expect(complain).not.toHaveBeenCalled();
    complain.mockRestore();
  });
});
