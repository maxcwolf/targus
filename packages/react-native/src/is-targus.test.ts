import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// React Native's globals, as its `TurboModuleRegistry` reads them.
const newArchitecture = 'nativeModuleProxy';
const oldArchitecture = '__turboModuleProxy';

/** `SettingsManager` with `settings`; `getConstants` needs its receiver, as a native one does. */
function settingsManager(settings: Record<string, unknown>) {
  return {
    settings,
    getConstants() {
      return { settings: this.settings };
    },
  };
}

/** A fresh copy of the module, which keeps its answer for the life of the app. */
async function load(): Promise<() => boolean> {
  return (await import('./is-targus.ts')).isTargus;
}

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, newArchitecture);
  Reflect.deleteProperty(globalThis, oldArchitecture);
});

describe('isTargus', () => {
  it('is true in an app launched with `-targus 1`, and stays so', async () => {
    Reflect.set(globalThis, newArchitecture, { SettingsManager: settingsManager({ targus: '1' }) });
    const isTargus = await load();

    expect(isTargus()).toBe(true);
    Reflect.deleteProperty(globalThis, newArchitecture);
    expect(isTargus()).toBe(true);
  });

  it('finds the settings of an app on the old architecture', async () => {
    const modules = (name: string) =>
      name === 'SettingsManager' ? settingsManager({ targus: '1' }) : null;
    Reflect.set(globalThis, oldArchitecture, modules);

    expect((await load())()).toBe(true);
  });

  it('is false in any other launch', async () => {
    Reflect.set(globalThis, newArchitecture, { SettingsManager: settingsManager({ other: '1' }) });

    expect((await load())()).toBe(false);
  });

  it('is false where there is no React Native, and where it has no settings', async () => {
    expect((await load())()).toBe(false);
    vi.resetModules();
    Reflect.set(globalThis, newArchitecture, {});
    Reflect.set(globalThis, oldArchitecture, () => null);
    expect((await load())()).toBe(false);
  });
});
