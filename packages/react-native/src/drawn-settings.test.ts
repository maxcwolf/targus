import { act, useEffect, useState } from 'react';
import { describe, expect, it } from 'vitest';

import { app, deviceSays, dimensions, emitterKey, mount } from '../test/captured-app.ts';

// What the CLI hears of the device's settings, which it changes while the app runs (ADR 0065).

describe('withTargus on what a story is drawn in', () => {
  it('says it with each story, and again when the device has changed', async () => {
    await mount(() => null);
    expect(app.log).toEqual(['mounted', { appearance: 'light', fontScale: 1 }]);
    // Else React Native's native module sends nothing in an app that never asks for the scheme.
    expect(app.listenedTo).toEqual(['appearanceChanged']);

    await deviceSays('appearanceChanged', { colorScheme: 'dark' });
    await deviceSays('didUpdateDimensions', dimensions(3.571));

    expect(app.log.filter((entry) => typeof entry !== 'string').slice(1)).toEqual([
      { appearance: 'dark', fontScale: 1 },
      { appearance: 'dark', fontScale: 3.571 },
    ]);
  });

  it('says it only after the story has drawn the change', async () => {
    function Story(): null {
      const [scheme, setScheme] = useState('light');
      useEffect(() => {
        app.emitter.addListener('appearanceChanged', (event) => {
          setScheme((event as { colorScheme: string }).colorScheme);
        });
      }, []);
      useEffect(() => {
        app.log.push(`drawn in ${scheme}`);
      }, [scheme]);
      return null;
    }
    await mount(Story);
    app.log = [];

    await deviceSays('appearanceChanged', { colorScheme: 'dark' });

    expect(app.log).toEqual(['drawn in dark', { appearance: 'dark', fontScale: 1 }]);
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
    app.modules = { SettingsManager: app.modules.SettingsManager };
    Reflect.set(globalThis, 'nativeModuleProxy', app.modules);
    Reflect.deleteProperty(globalThis, emitterKey);

    await mount(() => null);

    expect(app.log).toEqual(['mounted', { appearance: null, fontScale: null }]);
  });

  it('says nothing when nobody captures', async () => {
    Reflect.deleteProperty(app.modules, 'SettingsManager');

    const renderer = await mount(() => null);
    await act(() => {
      renderer.unmount();
      return Promise.resolve();
    });

    expect(app.log).toEqual(['mounted']);
    expect(app.listenedTo).toEqual([]);
  });
});
