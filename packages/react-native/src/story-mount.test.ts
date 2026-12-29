import { act, createElement, useState } from 'react';
import { describe, expect, it } from 'vitest';

import {
  app,
  createCounter,
  decorated,
  deviceSays,
  dimensions,
  forceRemount,
  mount,
} from '../test/captured-app.ts';

// When a story on screen is mounted anew, or taken down, during a capture (ADR 0042, ADR 0065).

describe('withTargus when the text size changes', () => {
  it('mounts the story anew, and says so before the story reports again', async () => {
    const counter = createCounter();
    await mount(counter.Story);
    app.log = [];

    await deviceSays('didUpdateDimensions', dimensions(2));
    await deviceSays('didUpdateDimensions', dimensions(1));

    expect(counter.mounts).toBe(3);
    expect(app.log).toEqual([
      ...['remounting', 'mounted', { appearance: 'light', fontScale: 2 }],
      ...['remounting', 'mounted', { appearance: 'light', fontScale: 1 }],
    ]);
  });

  it('leaves the story alone when only its window or the app.appearance does', async () => {
    const counter = createCounter();
    await mount(counter.Story);

    await deviceSays('didUpdateDimensions', { window: { width: 2, fontScale: 1 } });
    await deviceSays('appearanceChanged', { colorScheme: 'dark' });

    expect(counter.mounts).toBe(1);
    expect(app.log).not.toContain('remounting');
  });
});

describe('withTargus when the CLI is done with a story', () => {
  const takeDown = () =>
    act(() => {
      app.channelListeners.get('targus/takeDown')?.();
      return Promise.resolve();
    });

  it('takes it down, and mounts nothing as the device is put back', async () => {
    const renderer = await mount(() => createElement('RCTView'));
    await takeDown();
    app.log = [];
    await deviceSays('didUpdateDimensions', dimensions(2));

    expect(renderer.toJSON()).toBeNull();
    expect(app.log).toEqual([{ appearance: 'light', fontScale: 2 }]);
  });

  it('shows it again when Storybook remounts it', async () => {
    const counter = createCounter();
    const renderer = await mount(counter.Story);
    await takeDown();

    await forceRemount(renderer, counter.Story);

    expect(counter.mounts).toBe(2);
  });
});

describe('withTargus when Storybook remounts a story', () => {
  it('gives a story that threw another chance, and reports what it does with it', async () => {
    let isBroken = true;
    const Story = (): null => {
      if (isBroken) throw new Error('cannot lay out');
      return null;
    };
    const renderer = await mount(Story);
    await forceRemount(renderer, Story);
    isBroken = false;
    await forceRemount(renderer, Story);

    expect(app.log.filter((entry) => typeof entry === 'string')).toEqual([
      ...['error', 'remounting', 'error', 'remounting', 'mounted'],
    ]);
  });

  it('mounts a story anew once Storybook has prepared it, but not for its play function', async () => {
    const counter = createCounter();
    const renderer = await mount(counter.Story);
    app.channelListeners.get('forceRemount')?.({ storyId: 'a--b', keepsMount: true });

    await forceRemount(renderer, counter.Story);
    await act(() => {
      renderer.update(decorated(counter.Story));
      return Promise.resolve();
    });

    expect(counter.mounts).toBe(2);
  });

  it('has a play function wait for the new story, not act on the one that goes', async () => {
    const pressed: number[] = [];
    let mounts = 0;
    const Story = () => {
      const [mountedAs] = useState(() => (mounts += 1));
      const onPress = () => pressed.push(mountedAs);
      return createElement('RCTView', { testID: 'save', onPress });
    };
    const renderer = await mount(Story);
    const { onDevice } = await import('./on-device.ts');

    app.channelListeners.get('forceRemount')?.({ storyId: 'a--b' });
    const press = onDevice({ id: 'a--b' }).press('save');
    await act(() => {
      renderer.update(decorated(Story));
      return Promise.resolve();
    });
    await press;

    expect(pressed).toEqual([2]);
  });
});
